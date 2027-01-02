// Codex and the host communicate via two per-user local files. No shell,
// paths, scripts, programs or file contents are accepted in a job request.
import {mkdir,readFile,rename,unlink,writeFile,link} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
const modes=['daily','product'],sources=['sample','local']
const validId=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)
const check=x=>{if(!x)throw Error('Report action unavailable')}
const validTask=x=>x&&modes.includes(x.mode)&&sources.includes(x.source)
async function load(path){
  try{
    const s=await readFile(path,'utf8')
    check(s.length<=4096)
    return JSON.parse(s)
  }catch(e){if(e.code==='ENOENT')return null;throw e}
}
async function write(path,value,exclusive=false){
  const tmp=path+'.'+randomUUID()
  try{
    await writeFile(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'})
    if(exclusive)await link(tmp,path)
    else await rename(tmp,path)
  }finally{await unlink(tmp).catch(()=>{})}
}
function files(dir){
  const root=join(dir,'report-agent')
  return {root,state:join(root,'state.json'),request:join(root,'request.json')}
}
const active=j=>j&&['waiting','offered','saving'].includes(j.state)
export {load as loadMailbox,write as writeMailbox}
async function projectTool(root,action,args,name){
  const state=await load(join(root,name+'.json'))
  check(state&&validId(state.run)&&state.updated>Date.now()-15000)
  const {device,connected,job,granted}=state
  check(args&&typeof args==='object'&&!Array.isArray(args))
  if(action===name+'_status'){
    check(Object.keys(args).length===0)
    return {device,connected,job,granted,deviceApproval:state.deviceApproval,...(name==='cafe'?{kioskReady:state.kioskReady===true}:{})}
  }
  if(action===name)check(!Object.keys(args).length&&!job?.active)
  else check(action===name+'_cancel'&&Object.keys(args).length===1&&job?.active&&job.id===args.id)
  const id=action===name?randomUUID():args.id
  await write(join(root,name+'-command.json'),{id,action,at:Date.now(),run:state.run},true)
  return {device,id,state:'submitted'}
}
export async function reportTool(dir,action,args={}){
  const f=files(dir)
  for(const name of ['checkout','dispatch','cafe'])if(action.startsWith(name))return projectTool(f.root,action,args,name)
  const s=await load(f.state)
  check(s&&s.version===2&&validId(s.run)&&s.updated>Date.now()-15000)
  if(action==='status'){
    check(!Object.keys(args).length)
    const {device,online,receiving,client,job}=s
    return {device,online,receiving,client,job}
  }
  check(action==='request'||action==='cancel')
  if(action==='request')check(validTask(args)&&Object.keys(args).length===2&&!active(s.job))
  else check(validId(args.id)&&Object.keys(args).length===1&&s.job?.id===args.id&&['waiting','offered'].includes(s.job.state))
  const id=action==='request'?randomUUID():args.id
  await write(f.request,{action,id,run:s.run,at:Date.now(),...args},true)
  return {device:s.device,id,state:'submitted'}
}
export async function createReportAgent({dir,device,eligible,audit,now=Date.now}){
  const f=files(dir),run=randomUUID()
  await mkdir(f.root,{recursive:true,mode:0o700})
  let job=null,session=null,busy=false,closed=false,last='',lastWrite=0,queue=Promise.resolve()
  const update=async()=>{
    const d=eligible()
    const out={version:2,run,device:device.label,online:!!(d?.connected||d?.room),receiving:!!d?.room,client:d?.client??null,job}
    const text=JSON.stringify(out)
    if(text===last&&now()-lastWrite<4000)return
    await write(f.state,{...out,updated:now()})
    last=text;lastWrite=now()
  }
  async function transition(state){
    job={...job,state,changed:now()}
    if(!active(job))session=null
    await update()
    await audit.record(device.owner,'agent-report-'+job.mode,device.id,state)
  }
  function schedule(fn){
    const p=queue.then(fn)
    queue=p.catch(()=>{})
    return p
  }
  async function refresh(){
    const d=eligible()
    if(active(job)){
      if(!d)await transition('revoked')
      else if(job.expires<=now())await transition('expired')
      else if(session&&session!==d.room){
        session=null
        await transition(job.state==='saving'?'unconfirmed':'waiting')
      }
    }
    if(d?.room&&job?.state==='waiting'){
      session=d.room
      await transition('offered')
    }
  }
  async function poll(){
    if(closed||busy)return
    busy=true
    try{await schedule(async()=>{
      await refresh()
      const input=await load(f.request)
      if(input){
        try{
          if(input.run===run&&validId(input.id)&&Math.abs(now()-input.at)<30000){
            if(input.action==='request'&&validTask(input)&&Object.keys(input).length===6&&!active(job)&&eligible()){
              job={id:input.id,mode:input.mode,source:input.source,expires:now()+900000}
              await transition('waiting')
              await refresh()
            }else if(input.action==='cancel'&&job?.id===input.id&&['waiting','offered'].includes(job.state)){
              await transition('cancelled')
            }
          }
        }finally{await unlink(f.request).catch(()=>{})}
      }
      await update()
    })}finally{busy=false}
  }
  await poll()
  const timer=setInterval(()=>void poll().catch(()=>{}),500)
  timer.unref()
  return {
    tick:poll,
    status(r){
      const d=eligible()
      if(closed||!d||r!==(d.connected??d.room))return
      if(!d.room)return 'disabled'
      if(!job)return 'ready'
      if(active(job)&&job.expires<=now())return 'expired'
      return job.state
    },
    view(r){
      if(closed||!active(job)||r!==session||eligible()?.room!==r||job.expires<=now())return
      const {id,mode,source,state,expires}=job
      return {id,mode,source,state,expires}
    },
    handle(r,input){
      return schedule(async()=>{
        await refresh()
        check(!closed&&r===session&&eligible()?.room===r&&job?.id===input.id&&job.expires>now())
        if(job.state==='offered'){
          check(['decline','approve'].includes(input.decision))
          await transition(input.decision==='approve'?'saving':'declined')
        }else{
          check(job.state==='saving'&&['saved','failed'].includes(input.decision))
          await transition(input.decision)
        }
        return {ok:true}
      })
    },
    close(){closed=true;clearInterval(timer)}
  }
}
