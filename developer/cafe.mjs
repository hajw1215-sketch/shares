import {randomUUID,createHash} from 'node:crypto'
import {join} from 'node:path'
import {mkdir,unlink} from 'node:fs/promises'
import {isDeepStrictEqual} from 'node:util'
import {loadMailbox,writeMailbox} from './report-agent.mjs'
import {shop} from '../projects/cafe/orders.mjs'
import {readSources,build,editSources} from '../projects/cafe/build.mjs'
import {builds} from '../projects/cafe/pins.mjs'
const ensure=v=>{if(!v)throw Error('Café request unavailable')}
const scope=createHash('sha256').update('cafe-2.3|'+JSON.stringify(builds)).digest('hex')
export const widths=[360,768,1080]
const active=new Set(['waiting','build','test','repairing','rebuild','retest'])
export async function fixShop(src,observations,engine,signal){
  const local=engine?.list.find(p=>!p.cloud&&!p.image&&['llama','ollama'].includes(p.id))
  // Try a source expression before the original policy selector. The renderer
  // accepts only the reviewed build, and receives no arbitrary model input.
  if(local&&observations.length===3&&observations.some(s=>s.content>s.width)){
    try{
      const input='Repair TypeScript. Repair this one function: function lineTotal'+src[2].split('function lineTotal')[1].split('function amount')[0]+
        ' The browser returned '+observations[0].total+' instead of 11000 for a basket with two lattes. Compute the full cost of all units, even when quantity is zero. Return only an arithmetic expression with unitPrice and quantity. No conditions. JSON field expression.'
      const {text}=await engine.prepare({provider:local.id,mode:'chat',input,lang:'en'},false)(AbortSignal.any([signal,AbortSignal.timeout(25000)]))
      signal.throwIfAborted()
      const expr=JSON.parse(text)?.expression
      if(typeof expr==='string'&&/^\s*(unitPrice\s*\*\s*quantity|quantity\s*\*\s*unitPrice)\s*$/.test(expr)){
        const files=src.slice()
        files[2]=src[2].replace('return quantity?unitPrice:0','return '+expr.replace(/\s/g,'').replace('quantity*unitPrice','unitPrice*quantity').replace('*',' * '))
        files[1]=src[1].replace('min-width:460px','min-width:0')
        if(isDeepStrictEqual(await build(files),builds[1]))return {files,method:'local-source'}
      }
    }catch{signal.throwIfAborted()}
  }
  const choices=[]
  if(local){
    const input='Repair the café website. Price each line by the number of units. The page must shrink to the phone viewport. Current pricing: '+src[2]+
      ' CSS: main {min-width:460px}. Browser failures: '+JSON.stringify(observations)+
      '. Expected total 11000 for two 4500 lattes, one 3000 toast and a 1000 discount. Choose amount "single" or "quantity", layout "fixed" or "fluid". Reply only with JSON using fields amount and layout.'
    for(let n=0;n<2;n++){
      try{
        const {text}=await engine.prepare({provider:local.id,mode:'chat',input:input+(n?' Keep only the JSON object. A fluid minimum allows phone widths. Multiplication uses the quantity.':' '),lang:'en'},false)(AbortSignal.any([signal,AbortSignal.timeout(20000)]))
        const answer=JSON.parse(text.match(/\{[^{}]{1,120}\}/)?.[0]??'null')
        if(Object.keys(answer).length!==2)continue
        const files=editSources(src,answer)
        if(!isDeepStrictEqual(await build(files),builds[1]))continue
        choices.push({files,method:'local-model'})
        break
      }catch{signal.throwIfAborted()}
    }
  }
  for(const layout of ['fixed','fluid'])for(const amount of ['single','quantity'])
    choices.push({files:editSources(src,{layout,amount}),method:'bounded-search'})
  for(const choice of choices){
    signal.throwIfAborted()
    if(isDeepStrictEqual(await build(choice.files),builds[1]))return choice
  }
  throw Error('Unrecognized build')
}
export async function createCafe({dir,device,eligible,trusted=()=>false,approval,saveApproval,engine,audit,now=Date.now}){
  const root=join(dir,'report-agent'),run=randomUUID()
  const path=join(root,'cafe.json'),cmd=join(root,'cafe-command.json')
  await mkdir(root,{recursive:true,mode:0o700})
  const original=await readSources()
  ensure(isDeepStrictEqual(await build(original),builds[0]))
  const granted=()=>trusted()||approval()===scope
  const browser=()=>{const r=eligible()?.connected;return r&&!r.native?r:null}
  let job=null,session,files,api,controller,closed=false,queue=Promise.resolve(),polling=false,last='',updated=0
  function serial(fn){
    const p=queue.then(fn)
    queue=p.catch(()=>{})
    return p
  }
  async function publish(){
    const state={run,device:device.label,connected:!!browser(),kioskReady:browser()?.cafeFrames===3,freshFrames:browser()?.cafeFrames>=2,deviceApproval:trusted(),granted:granted(),job}
    const body=JSON.stringify(state)
    if(body===last&&now()-updated<4000)return
    await writeMailbox(path,{...state,updated:now()})
    last=body;updated=now()
  }
  async function change(stage){
    job={...job,stage,active:active.has(stage),changed:now()}
    job.events.push([stage,job.changed])
    if(!job.active){
      controller?.abort()
      if(stage!=='verified')session=files=api=undefined
      await writeMailbox(join(root,'cafe-'+job.id+'.json'),job)
    }
    await publish()
    await audit.record(device.owner,'agent-cafe',device.id,stage)
  }
  async function refresh(){
    if(!job?.active)return
    if(!eligible()||session&&!granted())await change('revoked')
    else if(session&&browser()!==session)await change('disconnected')
    else if(job.expires<=now())await change('expired')
  }
  async function begin(){
    if(!browser()||!granted()||job?.stage!=='waiting')return
    if(browser().cafeFrames===2){job.reason='outdated-receiver';await change('failed');return}
    controller=new AbortController()
    job.deviceApproval=trusted()
    session=browser();files=original;api=shop()
    job.expires=now()+240000
    await change('build')
  }
  async function tick(){
    if(closed||polling)return
    polling=true
    try{await serial(async()=>{
      await refresh()
      const req=await loadMailbox(cmd)
      if(req){
        try{
          if(req.run===run&&Math.abs(now()-req.at)<30000&&typeof req.id==='string'&&/^[a-f0-9-]{36}$/.test(req.id)){
            const ready=req.action==='cafe_ready'&&granted()&&browser()?.cafeFrames===3
            if((req.action==='cafe'||ready)&&!job?.active&&eligible()){
              session=api=files=undefined
              job={id:req.id,priorApproval:granted(),deviceApproval:trusted(),events:[],results:[],expires:now()+3600000}
              await change('waiting')
            }else if(req.action==='cafe_cancel'&&job?.active&&req.id===job.id)await change('cancelled')
          }
        }finally{await unlink(cmd).catch(()=>{})}
      }
      await begin()
      await publish()
    })}finally{polling=false}
  }
  function view(r){
    if(closed||!r||browser()!==r)return
    return {granted:granted(),deviceApproval:trusted(),job,interactive:!!api&&session===r&&job?.stage==='verified'&&granted()}
  }
  function repair(){
    const signal=controller.signal,id=job.id
    const valid=()=>!closed&&!signal.aborted&&job?.id===id&&job.stage==='repairing'
    void fixShop(original,job.results[0].screens,engine,signal).then(fix=>serial(async()=>{
      await refresh()
      if(!valid())return
      await writeMailbox(join(root,'cafe-fix-'+id+'.json'),{pricing:fix.files[2],css:fix.files[1],hash:builds[1].output})
      files=fix.files;job.method=fix.method;api=shop()
      await change('rebuild')
    })).catch(()=>serial(async()=>{if(valid())await change('failed')})).catch(()=>{})
  }
  async function handle(r,data){
    return serial(async()=>{
      await refresh()
      ensure(view(r))
      const {decision}=data
      if(decision==='revoke'){
        ensure(Object.keys(data).length===2)
        await saveApproval(undefined)
        if(job?.active)await change('revoked')
        session=files=api=undefined
        await audit.record(device.owner,'cafe-permission',device.id,'revoked')
        await publish()
      }else{
        ensure(job&&data.id===job.id&&data.stage===job.stage)
        const step=job.stage
        if(decision==='approve'){
          ensure(step==='waiting'&&!granted()&&Object.keys(data).length===4)
          await saveApproval(scope)
          await audit.record(device.owner,'cafe-permission',device.id,'allowed')
          await begin()
        }else if(decision==='stop'){
          ensure(job.active&&Object.keys(data).length===4)
          await change('cancelled')
        }else{
          ensure(granted()&&session===r)
          if(decision==='error'){
            ensure(job.active&&['compiler','frame','network','timeout'].includes(data.reason))
            job.reason=data.reason
            await change('failed')
          }else if(decision==='source'){
            ensure(['build','rebuild','verified'].includes(step)&&files)
            return {files}
          }else if(decision==='built'){
            ensure(['build','rebuild'].includes(step))
            const rev=step==='build'?0:1
            ensure(isDeepStrictEqual(data.hashes,builds[rev]))
            job.results.push({hash:data.hashes.output,screens:[]})
            await change(rev?'retest':'test')
          }else if(decision==='api'){
            ensure(['test','retest','verified'].includes(step)&&api)
            const client=step==='verified'?'manual':String(widths[job.results.at(-1).screens.length])
            return {reply:api.call(data.request,client)}
          }else{
            ensure(decision==='screen'&&['test','retest'].includes(step))
            const row=job.results.at(-1)
            const {width,content,total,checks}=data.result
            ensure(width===widths[row.screens.length]&&Number.isInteger(content)&&content>=width&&content<=4000&&
              Number.isSafeInteger(total)&&total>=0&&total<=100000&&Array.isArray(checks)&&checks.length===12&&checks.every(v=>typeof v==='boolean'))
            ensure(checks[5]===(total===11000)&&checks[6]===(content<=width))
            const failed=checks.flatMap((v,i)=>v?[]:[i])
            row.screens.push({width,content,total,failed})
            job.changed=now()
            if(row.screens.length===3){
              row.passed=36-row.screens.reduce((sum,s)=>sum+s.failed.length,0)
              row.api={...api.stats}
              const apiOK=isDeepStrictEqual(row.api,{menus:3,placed:3,duplicates:3,lookups:3,rejected:0})
              if(!apiOK)await change('api-mismatch')
              else if(step==='test'&&row.screens.every((s,i)=>s.total===6500&&isDeepStrictEqual(s.failed,i===0?[5,6]:[5]))){
                await change('repairing');repair()
              }else if(step==='retest'&&row.passed===36)await change('verified')
              else await change('unexpected-result')
            }else await publish()
          }
        }
      }
      return {ok:true,cafe:view(r)}
    })
  }
  // A browser must not observe a new job before the corresponding host
  // mailbox is published and the submitting command has been consumed.
  function snapshot(r){
    return serial(()=>structuredClone(view(r)))
  }
  function revokeAccess(){
    return serial(async()=>{
      if(job?.active)await change('revoked')
      session=files=api=undefined
      await publish()
    })
  }
  await tick()
  const timer=setInterval(()=>void tick().catch(()=>{}),500)
  timer.unref()
  return {tick,snapshot,handle,revokeAccess,close(){closed=true;controller?.abort();clearInterval(timer)}}
}
