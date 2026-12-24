import {join} from 'node:path'
import {mkdir,unlink} from 'node:fs/promises'
import {Worker} from 'node:worker_threads'
import {createHash,randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {loadMailbox,writeMailbox} from './report-agent.mjs'
import {sources,compileDispatch,repairDispatch} from './dispatch-build.mjs'
import {evaluate,pins} from '../docs/dispatch-worker.js'
const ok=v=>{if(!v)throw Error('Dispatch unavailable')}
const pending=['waiting','building','first','repairing','retry','stress','checking']
const scope=createHash('sha256').update('dispatch-2.2|96|4096|'+pins.first+'|'+pins.fixed).digest('hex')
async function benchmark(artifact,signal){
  const worker=new Worker(new URL('./dispatch-check.mjs',import.meta.url),{workerData:artifact,execArgv:[]})
  const stop=()=>void worker.terminate()
  const timer=setTimeout(stop,40000)
  signal.addEventListener('abort',stop,{once:true})
  try{
    return await new Promise((resolve,reject)=>{
      worker.once('message',resolve);worker.once('error',reject)
      worker.once('exit',()=>reject(Error('No worker result')))
    })
  }finally{clearTimeout(timer);signal.removeEventListener('abort',stop);stop()}
}

export async function createDispatch({dir,device,eligible,trusted=()=>false,approval,saveApproval,audit,engine,now=Date.now}){
  const root=join(dir,'report-agent'),run=randomUUID()
  const file=join(root,'dispatch.json'),command=join(root,'dispatch-command.json')
  await mkdir(root,{recursive:true,mode:0o700})
  const socket=()=>{const r=eligible()?.connected;return r&&!r.native?r:null}
  const granted=()=>trusted()||approval()===scope
  let job=null,session,controller,artifact,expected,files,closed=false,busy=false,queue=Promise.resolve(),last='',updated=0
  function serial(fn){
    const next=queue.then(fn)
    queue=next.catch(()=>{})
    return next
  }
  async function publish(){
    const row={run,device:device.label,connected:!!socket(),deviceApproval:trusted(),granted:granted(),job}
    const text=JSON.stringify(row)
    if(text===last&&now()-updated<4000)return
    await writeMailbox(file,{...row,updated:now()})
    updated=now();last=text
  }
  async function stage(name){
    job={...job,stage:name,active:pending.includes(name),changed:now()}
    job.events.push([name,job.changed])
    if(!job.active){
      controller?.abort();session=artifact=expected=files=undefined
      await writeMailbox(join(root,'dispatch-'+job.id+'.json'),job)
    }
    await publish()
    await audit.record(device.owner,'agent-dispatch',device.id,name)
  }
  async function refresh(){
    if(!job?.active)return
    if(closed||!eligible()||session&&!granted())await stage('revoked')
    else if(job.expires<=now())await stage('expired')
    else if(session&&socket()!==session)await stage('disconnected')
  }
  function background(fn,finish){
    const id=job.id,step=job.stage,signal=controller.signal
    const valid=()=>!closed&&!signal.aborted&&job.id===id&&job.stage===step
    void fn(signal).then(value=>serial(async()=>{
      await refresh()
      if(valid())await finish(value)
    })).catch(()=>serial(async()=>{if(valid())await stage('failed')})).catch(()=>{})
  }
  async function begin(){
    if(!socket()||!granted()||job?.stage!=='waiting')return
    controller=new AbortController()
    job.deviceApproval=trusted()
    session=socket();job.expires=now()+180000
    await stage('building')
    background(async()=>{
      const src=await sources()
      const art=await compileDispatch(src)
      return {src,art,truth:await evaluate(art,'first')}
    },async({src,art,truth})=>{
      files=src;artifact=art;expected=truth
      await stage('first')
    })
  }
  async function tick(){
    if(closed||busy)return
    busy=true
    try{await serial(async()=>{
      await refresh()
      const req=await loadMailbox(command)
      if(req){
        try{
          if(req.run===run&&Math.abs(now()-req.at)<30000&&typeof req.id==='string'&&/^[a-f0-9-]{36}$/.test(req.id)){
            if(req.action==='dispatch'&&!job?.active&&eligible()){
              job={id:req.id,expires:now()+3600000,events:[],results:[],priorApproval:granted(),deviceApproval:trusted()}
              await stage('waiting')
            }else if(req.action==='dispatch_cancel'&&job?.active&&req.id===job.id)await stage('cancelled')
          }
        }finally{await unlink(command).catch(()=>{})}
      }
      if(job?.stage==='waiting')await begin()
      await publish()
    })}finally{busy=false}
  }
  function view(r){
    if(closed||!r||r!==socket()||session&&r!==session)return
    const send=granted()&&job?.active&&['first','retry','stress'].includes(job.stage)&&job.expires>now()
    return {granted:granted(),deviceApproval:trusted(),job,artifact:send?artifact:undefined}
  }
  async function handle(r,data){
    return serial(async()=>{
      await refresh()
      ok(view(r))
      const {decision}=data
      if(decision==='revoke'){
        ok(Object.keys(data).length===2)
        await saveApproval(undefined)
        if(job?.active)await stage('revoked')
        await publish()
        await audit.record(device.owner,'dispatch-permission',device.id,'revoked')
      }else{
        ok(job?.active&&data.id===job.id&&data.stage===job.stage)
        if(decision==='stop'){
          ok(Object.keys(data).length===4)
          await stage('cancelled')
        }else if(decision==='approve'){
          ok(Object.keys(data).length===4&&job.stage==='waiting'&&!granted())
          await saveApproval(scope)
          await audit.record(device.owner,'dispatch-permission',device.id,'allowed')
          await begin()
        }else{
          const step=job.stage
          ok(decision==='result'&&granted()&&session===r&&['first','retry','stress'].includes(step)&&
            Object.keys(data).length===6&&data.digest===artifact.digest)
          const value=data.result
          if(value===null){await stage('runner-error')}
          else if(step==='stress'){
            ok(value.count===4096&&typeof value.trace==='string')
            const art=artifact
            await stage('checking')
            background(signal=>benchmark(art,signal),async truth=>{
              if(!isDeepStrictEqual(value,truth)||truth.passed!==4096)return stage('mismatch')
              job.results.push({stage:step,digest:art.digest,...truth})
              await stage('verified')
            })
          }else if(!isDeepStrictEqual(value,expected)){await stage('mismatch')}
          else{
            job.results.push({stage:step,digest:artifact.digest,...expected})
            if(step==='first'){
              const src=files,observed=expected
              await stage('repairing')
              background(signal=>repairDispatch(src,observed,engine,signal),async fix=>{
                await writeMailbox(join(root,'dispatch-source-'+job.id+'.json'),{
                  before:src['policy.ts'],after:fix.corrected['policy.ts'],digest:fix.artifact.digest})
                job.method=fix.method;artifact=fix.artifact;expected=fix.result
                await stage('retry')
              })
            }else if(expected.passed===96)await stage('stress')
            else await stage('failed')
          }
        }
      }
      return {ok:true,dispatch:view(r)}
    })
  }
  function revokeAccess(){
    return serial(async()=>{
      if(job?.active)await stage('revoked')
      await publish()
    })
  }
  const snapshot=r=>serial(()=>structuredClone(view(r)))
  await tick()
  const timer=setInterval(()=>void tick().catch(()=>{}),500)
  timer.unref()
  return {tick,view,snapshot,handle,revokeAccess,close(){closed=true;controller?.abort();clearInterval(timer)}}
}
