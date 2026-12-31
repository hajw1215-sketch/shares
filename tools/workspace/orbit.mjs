import {mkdir,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {hash,patch} from './core.mjs'
import {oracle,transition} from './host.mjs'
import {orbit} from './bundle.mjs'
import {loadProject,checkProject} from './project.mjs'
import {submit,unifiedDiff} from './trial.mjs'
import {previewBytes} from './screen.mjs'
import {local} from './vision.mjs'
import {trace} from './visual.mjs'
import {locate} from './source.mjs'
import {pick,review,finish,correction} from './orbit-model.mjs'

export const folder=fileURLToPath(new URL('../../projects/orbit/',import.meta.url))
const check=(ok,why)=>{if(!ok)throw Error(why)}
const digest=b=>createHash('sha256').update(b).digest('hex')
export function buttonFrom(reply,visible){
 check(typeof reply==='string'&&/^[a-z]{1,16}$/i.test(reply.trim()),'Unrecognized button')
 const matches=visible.filter(v=>v.toLowerCase()===reply.trim().toLowerCase())
 check(matches.length===1,'Button is not currently available')
 return matches[0]
}
const extra=[[5,3],[13,7],[17,0],[0,6],[1,9],[24,5],[9,2]]
export async function repair(spec,compiled,bad,ask){
 const index=spec.cases.findIndex(([rate,n])=>rate===bad.rate&&n===bad.guests)
 check(index>=0&&compiled.values[index]===bad.seen&&bad.seen!==bad.expected,'Missing failure')
 const targets=(await trace(spec,compiled.values,oracle,AbortSignal.timeout(45000))).filter(t=>t.rows.includes(index))
 check(targets.length===1,'No unique pricing dependency')
 const [fn]=targets,rejected=[]
 const cases=spec.cases.concat(extra)
 for(let i=0;i<3;i++){
   const answer=await ask(correction(fn,bad,rejected.at(-1)?.reason))
   try{
     const rhs=answer.expression.trim().replace(/^return\s+/,'').replace(/;$/,'')
     const {edit}=locate(spec.files,{target:fn.name,expression:rhs,diagnosis:'Incorrect review amount'})
     check(edit.file===fn.file&&edit.line===fn.line,'Unexpected patch location')
     const files=patch(spec.files,edit)
     checkProject({...spec,files})
     const built=await oracle({files,cases,entry:spec.entry})
     const fail=cases.findIndex(([p,n],k)=>built.values[k]!==p*n)
     check(fail===-1,'The total must reflect every guest at the same rate.')
     return {files,fix:{bad,target:fn.name,answer,edit,rejected,checks:cases.length,source:built.source}}
   }catch(e){
     rejected.push({answer,reason:e.message.slice(0,140)})
   }
 }
 throw Error('No safe passing repair')
}

export async function testOrbit({spec,guests,capture,ask,save=async()=>{},app}){
 checkProject(spec)
 check(spec.repair.mode==='react'&&!spec.repair.button&&[1,2,4].includes(guests),'Choose 1, 2 or 4 guests')
 const start=Date.now()
 const report={goal:{guests,rate:12},contract:await hash(spec),app,steps:[]}
 let parent,current=spec,scene,last
 const snap=async(compiled,button)=>{
   const project=button?{...current,repair:{...current.repair,button}}:current
   const {row,bytes,parent:link}=await capture(project,parent)
   previewBytes('data:image/webp;base64,'+bytes.toString('base64'))
   check(row.app===app&&row.source===compiled.source&&row.digest===compiled.digest&&
     row.canvas===digest(bytes)&&!row.failures.length&&row.passed===1,'Build or image mismatch')
   const expected=transition(scene,button,compiled.values)
   check(isDeepStrictEqual(row.interaction,expected),'Click receipt mismatch')
   check(!button||last!==row.canvas,'App did not change')
   const step={...row,frame:'frame-'+report.steps.length+'.webp'}
   await save(step.frame,bytes)
   parent=link
   scene=row.interaction
   last=row.canvas
   report.steps.push(step)
   return {step,bytes}
 }
 const observe=async(frame,query)=>{
   const response=await ask(query)
   frame.step.response=response
   frame.step.elapsedMs=Date.now()-start
   await save(frame.step.frame.replace('.webp','.json'),JSON.stringify(frame.step,null,2))
   return response
 }
 for(let round=0;round<2;round++){
   const compiled=await oracle({files:current.files,cases:current.cases,entry:current.entry})
   if(round)check(compiled.source===report.fix.source,'Rebuild mismatch')
   const menu=await snap(compiled)
   const intent=await observe(menu,pick(menu.bytes,guests))
   const option=buttonFrom(intent.button,scene.buttons)
   check(transition(scene,option,compiled.values).seats===guests,'Model chose a different party size')
   const quote=await snap(compiled,option)
   const read=await observe(quote,review(quote.bytes))
   check(read.total===scene.total,'Visual amount disagrees with the app')
   if(read.total!==guests*12){
     check(!round,'Wrong total after repair')
     const bad={guests,rate:12,seen:read.total,expected:guests*12}
     const {files,fix}=await repair(current,compiled,bad,ask)
     report.fix=fix
     await save('repair.diff',unifiedDiff(fix.edit))
     current={...current,files}
     continue
   }
   const confirm=buttonFrom(read.button,scene.buttons)
   check(transition(scene,confirm,compiled.values).page==='booked','Model did not choose to confirm')
   const pass=await snap(compiled,confirm)
   const end=await observe(pass,finish(pass.bytes))
   check(/^booked$/i.test(end.heading?.trim())&&end.total===guests*12&&scene.page==='booked','Booking not verified')
   report.status=round?'repaired':'passed'
   return {files:current.files,report}
 }
}

if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 const [device,out,count='2']=process.argv.slice(2)
 check(device&&out&&process.env.SHARES_VISION_DIR,'Set SHARES_VISION_DIR and pass DEVICE NEW_DIRECTORY [GUESTS]')
 const spec=await loadProject(folder)
 const app=(await orbit()).version
 await mkdir(out)
 const save=async(name,data)=>{
   await writeFile(join(out,name),data,{flag:'wx'})
   console.log(name)
 }
 const capture=(project,parent)=>submit(join(homedir(),'.shares','center'),project,device,console.log,parent)
 const {files,report}=await testOrbit({spec,app,guests:Number(count),ask:local,capture,save})
 for(const [file,text] of Object.entries(files))await save(file,text)
 await save('receipt.json',JSON.stringify({...report,model:'Qwen3-VL-2B-Instruct Q4_K_M'},null,2))
 console.log(report.status)
}
