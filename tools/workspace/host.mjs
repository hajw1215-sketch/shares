import {join} from 'node:path'
import {mkdir,readFile,unlink} from 'node:fs/promises'
import {randomUUID,createHash} from 'node:crypto'
import {Worker} from 'node:worker_threads'
import {setTimeout as delay} from 'node:timers/promises'
import {writeMailbox} from '../../developer/report-agent.mjs'
import {checkProject,propose} from './project.mjs'
import {plan,applySet,accepts} from './visual.mjs'
import {analyze,previewBytes} from './screen.mjs'
import {validateLab} from './lab-core.mjs'
import {orbit} from './bundle.mjs'
import {patch,hash} from './core.mjs'
// Both the receiver and the host enforce a transition from the last
// captured app state. Nothing in the protocol accepts a selector or script.
export function transition(before,button,values){
 const party={Solo:1,Duo:2,Crew:4}
 if(!button||button==='Back'&&before?.page==='review'||button==='Restart'&&before?.page==='booked')
   return {page:'pick',seats:0,total:0,buttons:Object.keys(party),button:button??null}
 if(before?.page==='pick'&&Object.hasOwn(party,button)){
   const seats=party[button],total=values[[1,2,4].indexOf(seats)]
   return {page:'review',seats,total,buttons:['Confirm','Back'],button}
 }
 if(before?.page==='review'&&button==='Confirm'&&before.total===12*before.seats)
   return {page:'booked',seats:before.seats,total:before.total,buttons:['Restart'],button}
 throw Error('Invalid booking transition')
}
const check=v=>{if(!v)throw Error('Workspace unavailable')}
async function write(path,data){
 for(let i=0;;i++){
  try{return await writeMailbox(path,data)}
  catch(e){if(i>=6||!['EPERM','EBUSY','EACCES'].includes(e.code))throw e;await delay(30*(i+1))}
 }
}
const read=async p=>JSON.parse(await readFile(p,'utf8'))
export function oracle(project){
 return new Promise((resolve,reject)=>{
   const w=new Worker(new URL('./oracle.mjs',import.meta.url),{workerData:project,resourceLimits:{maxOldGenerationSizeMb:192},execArgv:[]})
   const timer=setTimeout(()=>void w.terminate(),12000)
   w.on('message',row=>row?resolve(row):reject(Error('Build failed')))
   w.once('error',reject)
   w.once('exit',()=>{clearTimeout(timer);reject(Error('Worker stopped'))})
 })
}
export async function workspace({dir,device,eligible,allowed,engine,now=Date.now}){
 // Anonymous request counters for this listener, never proof of a device identity.
 const loads={version:0,shell:0,worker:0,compiler:0}
 const root=join(dir,'workspace'),nonce=randomUUID(),cmd=join(root,'submit.json')
 await mkdir(root,{recursive:true})
 let delivery,job,session,spec,files,base,edit,answer,controller,closed=false,busy=false,stamp=0,last=''
 let chain=Promise.resolve()
 const serial=fn=>{const p=chain.then(fn);chain=p.catch(()=>{});return p}
 const room=()=>eligible()?.connected
 const live=()=>!closed&&session&&room()===session&&allowed()&&job?.active&&now()<job.deadline
 const path=name=>join(root,name+'.json')
 async function publish(){
   const s={nonce,loads,runner:room()?.runner,health:room()?.health,device:device.label,connected:!!room(),client:!!room()?.workspace24,charts:!!room()?.charts,canvas:!!room()?.canvas,flow:room()?.flow,lab:room()?.lab,react:room()?.react,allowed:allowed(),job}
   const str=JSON.stringify(s)
   if(str===last&&now()-stamp<3000)return
   stamp=now()
   await write(path('state'),{...s,updated:stamp})
   last=str
 }
 async function stage(name,active=true){
   job.stage=name;job.active=active
   job.events.push([name,now()-job.started])
   if(!active){
     controller?.abort()
     await write(path(job.id),job)
   }
   await publish()
 }
 async function refresh(){
   if(job?.active&&!live())await stage(!allowed()?'revoked':room()!==session?'disconnected':'expired',false)
 }
 async function prepare(){
   check(live())
   files=patch(base,edit)
   answer=await oracle(job.mode==='lab'?spec:{files,entry:spec.entry,cases:spec.cases})
   check(live())
   if(job.rev&&job.mode==='visual')check(answer.source===job.batch.source&&answer.values.every((v,i)=>accepts(v,spec.expected[i])))
   if(job.rev&&spec.repair.mode==='source')check(answer.values.every((v,i)=>v===spec.expected[i]))
   if(job.mode==='react')job.expected=transition(job.before,spec.repair.button,answer.values)
   await stage('offered')
 }
 async function tick(){
   if(closed||busy)return
   busy=true
   try{
    await refresh()
    let row
    try{row=await read(cmd)}catch(e){if(e.code!=='ENOENT')throw e}
    if(row){
      await unlink(cmd)
      if(row.nonce!==nonce||Math.abs(now()-row.at)>15000||!allowed()||!room()?.workspace24||job?.active||!/^[a-f0-9-]{36}$/.test(row.id))return
      const lab=row.spec?.repair?.mode==='lab'
      const react=row.spec?.repair?.mode==='react'
      if(row.parent&&(row.parent!==job?.id||session!==room()||job?.stage!=='captured'||job.mode!==(lab?'lab':react?'react':'vision')))return
      const prior=job?.attempts.at(-1)
      if(react&&row.spec.repair.button&&(!row.parent||prior?.source!==await hash(row.spec.files)))return
      lab?validateLab(row.spec):checkProject(row.spec)
      spec=row.spec
      session=room()
      controller=new AbortController()
      base=spec.files;edit=spec.change
      delivery=null
      job={id:row.id,name:spec.name,started:now(),deadline:now()+(spec.repair.mode==='source'?540000:240000),events:[],attempts:[],rev:0,
        files:Object.keys(base),initial:await hash(base),change:edit,total:spec.expected.filter(x=>x!==null).length}
      if(lab){
        job.mode='lab'
        if(!session.lab||spec.repair.flow===true&&!session.flow){await stage('unsupported-client',false);return}
        await engine?.release?.()
        job.parent=row.parent
      }
      if(react){
        job.mode='react'
        job.app=(await orbit()).version
        if(session.react!==job.app){await stage('unsupported-client',false);return}
        await engine?.release?.()
        job.parent=row.parent
        job.before=prior?.interaction
      }
      if(spec.repair.mode==='vision'){
        job.mode='vision'
        if(!session.canvas){await stage('unsupported-client',false);return}
      }
      if(spec.repair.mode==='visual'){
        job.mode='visual'
        job.deadline=job.started+900000
        if((spec.repair.renderer==='bars'&&!session.charts)||(spec.repair.renderer==='canvas'&&!session.canvas)){await stage('unsupported-client',false);return}
      }
      await stage('validating')
      await prepare()
    }
    await publish()
   }catch{if(job?.active)await stage('failed',false)}
   finally{busy=false}
 }
 const timer=setInterval(()=>{if(!busy)void serial(tick).catch(()=>{})},600)
 const view=r=>r===room()?{allowed:allowed(),job:job&&{id:delivery??job.id,name:job.name,stage:job.stage,rev:delivery?0:job.rev,total:job.total,passed:job.attempts.at(-1)?.passed,active:job.active}}:undefined
 // Each full snapshot uses a new delivery ID. A receiver cannot mix
 // revisions, even when it supports only the original single-line editor.
 function repairVisual(values,screen){
   const pending=job,signal=controller.signal
   const current=()=>job===pending&&job.active&&job.stage==='repairing'
   void plan(spec,values,screen,engine,oracle,signal,progress=>serial(async()=>{
     if(current()&&live()){job.progress=progress;await publish()}
   })).then(batch=>serial(async()=>{
     if(!current()||!live())return
     const next=applySet(files,batch.edits)
     check(await hash(next)===batch.source)
     job.batch=batch
     job.rev++
     delivery=randomUUID()
     base=next;edit=null
     await stage('patching')
     await prepare()
   })).catch(error=>serial(async()=>{
     if(job!==pending||!job.active)return
     await refresh()
     if(!job.active)return
     job.failure=error.name==='TimeoutError'?'model-timeout':error.message.slice(0,140)
     await stage('repair-failed',false)
   }))
 }
 function repair(observed){
   const pending=job
   const signal=controller.signal
   const valid=()=>job===pending&&live()&&job.stage==='repairing'
   const source=spec.repair.mode==='source'
   const request=source?import('./source.mjs').then(({generateRepair})=>
     generateRepair(engine,spec,files,observed,signal,oracle,info=>serial(async()=>{
       if(!valid())return
       job.rejections??=[]
       job.rejections.push(info)
       await publish()
     }))):
     propose(engine,spec,files,observed,signal).then(edit=>({edit}))
   void request.then(({edit:fix,diagnosis,proposal,raw,model,checks,rejected})=>serial(async()=>{
     if(!valid())return
     base=files;edit=fix
     job.rev++;job.model=engine.list.find(e=>e.id==='llama'||e.id==='ollama')?.model
     if(source)Object.assign(job,{mode:'source',diagnosis,proposal,raw,model,checks,rejected})
     job.fix=fix
     await stage('patching')
     await prepare()
   })).catch(error=>serial(async()=>{
     if(job!==pending||!job.active)return
     await refresh()
     if(!job.active)return
     if(source)job.failure=error?.name==='TimeoutError'?'model-timeout':
       job.rejections?.length===3?'no-valid-patch':'inference-or-validation'
     await stage('repair-failed',false)
   }))
 }
 async function handle(r,m){
  return serial(async()=>{
   await refresh()
   check(r===session&&live()&&m.id===(delivery??job.id)&&m.rev===(delivery?0:job.rev))
   if(m.op==='cancel'){
     if(['receive','storage','edit','build','run','receipt','worker','compiler','timeout'].includes(m.reason))job.failure=m.reason
     await stage('cancelled',false);return {ok:true}}
   if(m.op==='take'){
    check(job.stage==='offered')
    await stage('editing')
    return {files:job.rev&&!delivery?undefined:base,edit,button:spec.repair.button,parent:job.parent,
      flow:spec.repair.flow===true,steps:spec.repair.steps,view:job.mode==='lab'?'lab':job.mode==='react'?'react':job.mode==='vision'?'canvas':job.mode==='visual'?spec.repair.renderer:undefined,
      layers:job.mode==='vision'||(job.mode==='visual'&&spec.repair.renderer==='canvas')?spec.repair.layers:undefined,entry:spec.entry,cases:spec.cases,base:await hash(base)}
   }
   if(m.op==='saved'){
    check(job.stage==='editing'&&m.source===answer.source)
    await stage('building')
    return {ok:true}
   }
   if(m.op==='built'){
    check(job.stage==='building'&&m.digest===answer.digest&&m.source===answer.source)
    await stage('running')
    return {ok:true}
   }
   if(m.op==='result'){
    check(job.stage==='running'&&m.digest===answer.digest)
    if(JSON.stringify(m.values)!==JSON.stringify(answer.values)){await stage('mismatch',false);return {ok:false}}
    const failures=m.values.flatMap((v,i)=>accepts(v,spec.expected[i])?[]:[{input:spec.cases[i],expected:spec.expected[i],actual:v}])
    const row={source:answer.source,digest:answer.digest,passed:job.total-failures.length,failures}
    if(job.mode==='visual'){
      try{row.screen=await analyze(m.preview,spec.repair.regions)}
      catch{await stage('invalid-screen',false);return {ok:false}}
      await refresh()
      check(live())
    }
    if(job.mode==='lab'){
      const {states,overflow}=m.interaction??{}
      check(session.lab&&JSON.stringify(states)===JSON.stringify(answer.states))
      check(Array.isArray(overflow)&&overflow.length<=8&&overflow.every(x=>/^[a-z0-9]{1,10}$/.test(x.tag)&&
        [x.width,x.available].every(n=>Number.isInteger(n)&&n>=0&&n<100000)))
      row.interaction={states,overflow:overflow.map(({tag,width,available})=>({tag,width,available}))}
    }
    if(job.mode==='react'){
      if(session.react!==job.app||JSON.stringify(m.interaction)!==JSON.stringify(job.expected)||
        !answer.values.every(v=>v>=0&&v<10000)){await stage('invalid-interaction',false);return {ok:false}}
      row.interaction=m.interaction
      row.app=job.app
    }
    if(['vision','react','lab'].includes(job.mode)){
      try{row.canvas=createHash('sha256').update(previewBytes(m.preview)).digest('hex')}
      catch{await stage('invalid-screen',false);return {ok:false}}
    }
    if(m.preview){
      check(typeof m.preview==='string'&&m.preview.length<=22000&&/^data:image\/webp;base64,[a-zA-Z0-9+/]+=*$/.test(m.preview))
      await write(path(job.id+'-preview-'+job.rev),{preview:m.preview})
      row.preview=true
    }
    job.attempts.push(row)
    // A capture proves execution only. The host-side vision client owns the review.
    if(['vision','react','lab'].includes(job.mode)){
      await refresh()
      check(live())
      await stage(failures.length?'failed':'captured',false)
      return {ok:!failures.length}
    }
    if(job.mode==='visual'&&job.rev&&row.screen.sha256===job.attempts[0].screen.sha256&&!job.attempts[0].screen.passed){
      await stage('stale-screen',false);return {ok:false}
    }
    if(!failures.length&&(!row.screen||row.screen.passed)){
      await write(path(job.id+'-files'),files)
      await stage('verified',false)
    }else if(!job.rev){
      await stage('repairing')
      if(job.mode==='visual')repairVisual([...m.values],row.screen)
      else repair([...m.values])
    }else await stage('failed',false)
    return {ok:true}
   }
   throw Error('Invalid stage')
  })
 }
 return {view,handle,loads,revoke:()=>serial(async()=>{if(job?.active)await stage('revoked',false);await publish()}),
   close(){closed=true;clearInterval(timer);controller?.abort()}}
}
