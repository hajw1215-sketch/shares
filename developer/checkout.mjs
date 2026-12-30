import {join} from 'node:path'
import {mkdir,unlink} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import {loadMailbox,writeMailbox} from './report-agent.mjs'
import {checkoutBuild,runPrices,repair,sales,reference,patch} from './checkout-build.mjs'
const check=x=>{if(!x)throw Error('Checkout unavailable')}
const timed=new Set(['waiting','first','repairing','retry','baseline'])
const stages=new Set(['first','retry','baseline'])
const totals=sales.map(reference)
export async function createCheckout({dir,device,eligible,trusted=()=>false,automatic=()=>false,audit,engine,now=Date.now}){
  const root=join(dir,'report-agent'),run=randomUUID()
  const state=join(root,'checkout.json'),command=join(root,'checkout-command.json')
  await mkdir(root,{recursive:true,mode:0o700})
  let job=null,session,artifact,controller,closed=false,busy=false,previous='',last=0,queue=Promise.resolve()
  const binding=createHash('sha256').update(JSON.stringify([device.id,device.binding,device.fingerprint])).digest('hex')
  const renewable=()=>job?.deviceApproval&&trusted()&&automatic()&&!!eligible()
  let resuming=false,previousRun
  function serial(fn){
    const next=queue.then(fn)
    queue=next.catch(()=>{})
    return next
  }
  const browser=()=>{
    const d=eligible()
    return d?.connected&&!d.connected.native?d.connected:null
  }
  async function persist(){
    const out={run,binding,device:device.label,connected:!!browser(),deviceApproval:trusted(),granted:trusted(),job}
    const text=JSON.stringify(out)
    if(previous===text&&now()-last<4000)return
    await writeMailbox(state,{...out,updated:now()})
    previous=text;last=now()
  }
  async function change(stage,build){
    artifact=build
    job={...job,stage,active:timed.has(stage),changed:now()}
    if(!job.active){
      controller?.abort()
      await writeMailbox(join(root,'checkout-'+job.id+'.json'),job)
    }
    await persist()
    await audit.record(device.owner,'agent-checkout',device.id,stage)
  }
  async function refresh(){
    if(!job?.active)return
    if(closed)return
    if(!eligible()||job.deviceApproval&&!trusted())await change('revoked')
    else if(job.expires<=now())await change('expired')
    else if(resuming||session&&session!==browser()){
      if(!renewable()){resuming=false;return change('disconnected')}
      const next=browser()
      if(!next){resuming=true;return}
      const resumedHost=resuming&&!session
      session=next;resuming=false
      job.reconnects=(job.reconnects||0)+1
      job.resumedAt=now()
      await persist()
      if(resumedHost&&job.stage==='repairing')correct(artifact,job.results[0].values)
    }
  }
  async function start(r,automatic){
    session=r
    job.deviceApproval=automatic
    job.started=now()
    job.expires=job.started+120000
    try{
      const first=await checkoutBuild('first')
      await refresh()
      if(job.active)await change('first',first)
    }catch{await change('failed')}
  }
  async function poll(){
    if(closed||busy)return
    busy=true
    try{await serial(async()=>{
      await refresh()
      const req=await loadMailbox(command)
      if(req){
        try{
          const pendingCancel=previousRun&&req.run===previousRun&&req.action==='checkout_cancel'
          if((req.run===run||pendingCancel)&&Math.abs(now()-req.at)<30000&&typeof req.id==='string'&&/^[a-f0-9-]{36}$/.test(req.id)){
            if(req.action==='checkout'&&!job?.active&&eligible()){
              session=null;resuming=false;previousRun=undefined
              controller=new AbortController()
              job={id:req.id,priorApproval:trusted(),expires:now()+3600000,results:[]}
              await change('waiting')
            }else if(req.action==='checkout_cancel'&&job?.active&&job.id===req.id)await change('cancelled')
          }
        }finally{await unlink(command).catch(()=>{})}
      }
      if(job?.stage==='waiting'&&trusted()&&browser())await start(browser(),true)
      await persist()
    })}finally{busy=false}
  }
  function correct(first,values){
    const id=job.id,signal=controller.signal
    void repair(first,values,engine,signal).catch(()=>null).then(fix=>serial(async()=>{
      if(closed||signal.aborted)return
      await refresh()
      if(closed||job.id!==id||job.stage!=='repairing'||signal.aborted)return
      if(!fix)return fallback()
      const {method,checks,edit}=fix
      job.repair={method,checks,edit}
      await writeMailbox(join(root,'build-'+id+'.json'),{id,original:first.source,corrected:fix.artifact.source,digest:fix.artifact.digest})
      await change('retry',fix.artifact)
    })).catch(()=>serial(async()=>{
      if(!closed&&job?.id===id&&job.stage==='repairing')await fallback()
    })).catch(()=>{})
  }
  async function fallback(){
    if(job.stage==='baseline')return change('failed')
    try{await change('baseline',await checkoutBuild('baseline'))}
    catch{await change('failed')}
  }
  function view(r){
    if(closed||resuming||!job||!r||r!==browser()||session&&r!==session||job.active&&job.expires<=now())return
    if(job.deviceApproval&&!trusted()&&job.active)return
    const {id,stage,results,repair,expires}=job
    return {id,stage,results,repair,expires,artifact:artifact?{digest:artifact.digest,bytes:artifact.bytes}:undefined}
  }
  async function handle(r,data){
    return serial(async()=>{
      await refresh()
      check(job?.active&&view(r)&&data.id===job.id&&data.stage===job.stage)
      const {stage,decision}=data
      if(decision==='stop'){
        check(Object.keys(data).length===4)
        await change('cancelled')
      }else if(stage==='waiting'){
        check(decision==='approve'&&Object.keys(data).length===4)
        await start(r,trusted())
      }else{
        check(stages.has(stage)&&session===r&&decision==='result'&&Object.keys(data).length===6&&data.digest===artifact.digest)
        const values=data.values
        if(values===null){
          job.results.push({stage,error:'runner',digest:artifact.digest})
          await fallback()
        }else{
          check(Array.isArray(values)&&values.length===sales.length&&values.every(Number.isSafeInteger))
          const observed=runPrices(artifact)
          const matches=values.every((v,i)=>v===observed[i])
          const passed=values.filter((v,i)=>v===totals[i]).length
          job.results.push({stage,digest:artifact.digest,values,passed,matches,at:now()})
          if(!matches)await fallback()
          else if(stage==='first'&&passed<totals.length){
            const first=artifact
            await change('repairing')
            correct(first,values)
          }else if(stage==='first')await change('no-failure')
          else if(passed!==totals.length)await fallback()
          else await change(stage==='retry'?'verified':'restored')
        }
      }
      return {ok:true,checkout:view(r)}
    })
  }
  function revokeAccess(){
    return serial(async()=>{
      if(job?.active)await change('revoked')
      await persist()
    })
  }
  const snapshot=r=>serial(()=>structuredClone(view(r)))
  // Rebuild from the reviewed fixture. No module bytes or executable source from disk.
  async function recover(){
    const saved=await loadMailbox(state).catch(()=>null)
    const j=saved?.job
    if(!j?.active||!j.deviceApproval||saved.binding!==binding||!trusted()||!automatic()||!eligible())return
    if(!/^[a-f0-9-]{36}$/.test(j.id)||!Number.isSafeInteger(j.started)||j.started>now()||
       j.expires!==j.started+120000||j.expires<=now()||!['first','repairing','retry'].includes(j.stage)||
       !Array.isArray(j.results)||j.results.length!==(j.stage==='first'?0:1))return
    if(await loadMailbox(join(root,'checkout-'+j.id+'.json')))return
    const first=await checkoutBuild('first')
    let current=first
    if(j.results.length){
      const row=j.results[0]
      if(row?.stage!=='first'||!row.matches||row.digest!==first.digest||row.passed!==2||
         JSON.stringify(row.values)!==JSON.stringify(runPrices(first)))return
    }
    if(j.stage==='retry'){
      if(j.repair?.edit?.op!=='sub'||j.repair.edit.floor!==true||j.repair.checks!==72)return
      current=await patch(first.source,j.repair.edit)
      if(!runPrices(current).every((v,i)=>v===totals[i]))return
    }
    previousRun=saved.run
    job={...j,hostRestarts:(j.hostRestarts||0)+1}
    artifact=current;controller=new AbortController();resuming=true
  }
  await recover()
  await poll()
  const timer=setInterval(()=>void poll().catch(()=>{}),500)
  timer.unref()
  return {view,snapshot,handle,revokeAccess,tick:poll,close(){closed=true;controller?.abort();clearInterval(timer)}}
}
