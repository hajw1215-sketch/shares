import {repairWidth} from './width.mjs'
import {inspect,pickPolicy} from './boarding.mjs'
import {load,compile,repair} from './build.mjs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {mkdir,unlink} from 'node:fs/promises'
import {loadMailbox,writeMailbox} from '../../developer/report-agent.mjs'

// One reviewed host project. Only numerical sample observations are accepted.
export async function frameLoop({dir,device,eligible,allowed,engine,now=Date.now}){
 const root=join(dir,'frame')
 await mkdir(root,{recursive:true})
 const nonce=randomUUID(),project=await load()
 const cmd=join(root,'request.json')
 const room=()=>allowed()&&eligible()?.connected
 let session,job,active,files,artifact,ctrl,closed=false,queue=Promise.resolve(),stamp=0,prior=''
 const serialize=fn=>{const next=queue.then(fn);queue=next.catch(()=>{});return next}
 const valid=()=>!closed&&active&&session===room()&&now()<job.expires
 async function persist(){
   const r=room()
   const s={nonce,device:device.label,available:!!r?.frame25,boarding:!!r?.boarding,active:!!active,job}
   const json=JSON.stringify(s)
   if(prior===json&&now()-stamp<3000)return
   await writeMailbox(join(root,'state.json'),{...s,updated:now()})
   prior=json;stamp=now()
 }
 async function stage(name,done=false){
   job.stage=name
   job.events.push([name,now()-job.started])
   if(done){
     active=false;ctrl.abort()
     await writeMailbox(join(root,job.id+'.json'),job)
   }
   await persist()
 }
 async function check(){
   if(active&&!valid())await stage(!allowed()?'revoked':session!==room()?'disconnected':'expired',true)
 }
 async function tick(){
   if(closed)return
   await check()
   const req=await loadMailbox(cmd)
   if(req){
     await unlink(cmd)
     if(req.nonce!==nonce||Math.abs(now()-req.at)>20000)return
     if(req.stop&&active&&req.stop===job.id){await stage('cancelled',true);return}
     if(req.kind!==undefined&&(!['boarding','width'].includes(req.kind)||!room()?.boarding))return
     if(active||!room()?.frame25||typeof req.id!=='string'||!/^[a-f0-9-]{36}$/.test(req.id))return
     session=room();files=project.files;ctrl=new AbortController()
     active=true
     job={id:req.id,started:now(),expires:now()+120000,events:[],results:[]}
     if(req.kind==='boarding'||req.kind==='width'){
       if(req.kind==='width')job.width=true
       job.kind='boarding'
       await stage('first')
       return
     }
     try{
       await stage('building')
       artifact=await compile(project,files)
       await check()
       if(valid())await stage('first')
     }catch{await stage('build-failed',true)}
   }
   await persist()
 }
 const view=r=>{
   if(!r||r!==room()||!r.frame25||session!==r||!job)return
   const {id,stage,results}=job
   if(job.kind==='boarding')return {id,stage,boarding:true,mode:job.policy?.mode||'fixed',results}
   const data=valid()&&['first','retry'].includes(stage)?{bytes:artifact.bytes,digest:artifact.digest,cases:project.cases}:undefined
   return {id,stage,passed:results.map(x=>x.passed),artifact:data}
 }
 function fix(values){
   const pending=job
   void repair(engine,project,files,values,ctrl.signal).then(next=>serialize(async()=>{
     if(pending!==job||!valid())return
     job.edit=next.edit
     job.model=engine.list.find(p=>['llama','ollama'].includes(p.id)&&!p.cloud&&!p.image)?.model
     files=next.files;artifact=next.build
     await stage('retry')
   })).catch(()=>serialize(async()=>{
     if(pending===job&&active)await stage('repair-failed',true)
   })).catch(()=>{})
 }
 function repairBoarding(){
   const pending=job
   const repairLayout=job.width?repairWidth:pickPolicy
   void repairLayout(engine,job.results[0],ctrl.signal).then(policy=>serialize(async()=>{
     await check()
     if(job!==pending||!valid())return
     job.policy=policy
     await stage('retry')
   })).catch(()=>serialize(async()=>{
     if(job===pending&&active)await stage('repair-failed',true)
   })).catch(()=>{})
 }
 const handle=(r,m)=>serialize(async()=>{
   await check()
   if(!valid()||r!==session||m.id!==job.id||m.stage!==job.stage)throw Error('Not current')
   if(m.op==='stop'){await stage('cancelled',true);return {ok:true}}
   if(job.kind==='boarding'){
     if(!r.boarding||!['first','retry'].includes(job.stage)||m.op!=='boarding')throw Error('Unexpected measurement')
     const result=inspect(m.sample,job.policy?.mode||'fixed')
     const control=inspect(m.control,'fixed')
     if(control.target!==1024||!control.passed)throw Error('Bad control')
     job.control=control
     job.results.push(result)
     if(job.stage==='first'){
       if(result.passed)await stage('no-failure',true)
       else {await stage('repairing');repairBoarding()}
     }else if(result.target!==job.results[0].target)await stage('resized',true)
     else await stage(result.passed?'verified':'failed',true)
     return {ok:true}
   }
   if(!['first','retry'].includes(job.stage)||m.digest!==artifact.digest||m.op!=='observed')throw Error('Unexpected result')
   if(JSON.stringify(artifact.expected)!==JSON.stringify(m.values)){await stage('mismatch',true);return {ok:false}}
   const passed=m.values.filter(([w,h],i)=>w===project.cases[i][0]-2*project.cases[i][1]&&h===project.expected[i]).length
   job.results.push({digest:artifact.digest,source:artifact.source,checks:artifact.checks,values:m.values,passed})
   if(passed===project.expected.length){
     await writeMailbox(join(root,job.id+'-files.json'),files)
     await stage('verified',true)
   }else if(job.stage==='first'){
     await stage('repairing')
     fix(m.values)
   }else await stage('failed',true)
   return {ok:true}
 })
 let busy=false
 const timer=setInterval(()=>{
   if(busy||closed)return
   busy=true;serialize(tick).catch(()=>{}).finally(()=>{busy=false})
 },500)
 return {view,handle,revoke:()=>serialize(check),close(){closed=true;ctrl?.abort();clearInterval(timer)}}
}
