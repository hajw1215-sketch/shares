import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {randomUUID,createHash} from 'node:crypto'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {submit} from './trial.mjs'
import {writeMailbox} from '../../developer/report-agent.mjs'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {loadProject,checkProject} from './project.mjs'
import {runVision,verdict,proposeVision} from './vision.mjs'
import {hash} from './core.mjs'
import {oracle,workspace} from './host.mjs'

const dir=fileURLToPath(new URL('../../projects/sunrise/',import.meta.url))
const sample=await loadProject(dir)
const bad={status:'defect',largest:'COLD BR',evidence:'Title clipped'}
const good={status:'clean',largest:'COLD BREW',evidence:'Everything is readable'}
const proposal={diagnosis:'Scale consistently',edits:[{target:'headingSize',expression:'Math.min(61, designSize * zoom)'}]}
const pixels=await Promise.all([0,1].map(i=>readFile(dir+'verified/screen-'+i+'.webp')))
function mock({repeat=false,wrong=false}={}){
 let n=0
 return async(spec,parent)=>{
   assert.equal(parent,n?1:undefined)
   const bytes=pixels[repeat?0:n];n++
   const {source,digest}=await oracle(spec)
   return {parent:n,row:{source,digest:wrong?'stale':digest,failures:[],canvas:createHash('sha256').update(bytes).digest('hex')},bytes}
 }
}
test('manifest cannot contain repair hints, regions or off-project targets',()=>{
 for(const k of ['task','regions','requirements','target','prompt','model','url']){
   assert.throws(()=>checkProject({...sample,repair:{...sample.repair,[k]:[]}}))
 }
 assert.throws(()=>checkProject({...sample,expected:[null,null]}))
})
test('partial transcription can override a contradictory clean opinion',()=>{
 assert.equal(verdict({...bad,status:'clean'},sample.repair.layers).status,'defect')
 assert.equal(verdict({...good,largest:'unrelated'},sample.repair.layers).status,'unsure')
 assert.throws(()=>verdict({},sample.repair.layers))
})

test('screens arrive blind, code sees diagnosis only after review, fresh screenshot graded separately',async()=>{
 const requests=[]
 const out=await runVision(sample,mock(),async request=>{
   requests.push(request)
   if(request.image){
     assert.doesNotMatch(request.prompt,/COLD|headingSize|BREW|Sunrise|cut off by the right/)
     assert.equal(request.image,pixels[requests.length===1?0:1].toString('base64'))
     return requests.length===1?bad:good
   }
   assert.match(request.prompt,/COLD BR/)
   assert.match(request.prompt,/headingSize/)
   return proposal
 })
 assert.equal(requests.length,3)
 assert.equal(out.report.status,'rechecked')
 assert.equal(out.report.batches[0].source,await hash(out.files))
 assert.notEqual(out.files['type.ts'],sample.files['type.ts'])
})
test('detected label collisions override a missed defect',()=>{
 const overlaps=[{labels:['name','time'],box:[2,20,52,34],sharedInk:33}]
 const result=verdict(good,sample.repair.layers,overlaps)
 assert.equal(result.status,'defect')
 assert.match(result.reason,/name and time/)
})
test('a clean or uncertain review cannot silently edit the source',async()=>{
 const clean=await runVision(sample,mock(),async()=>good)
 assert.equal(clean.report.status,'no-change')
 assert.deepEqual(clean.files,sample.files)
 await assert.rejects(runVision(sample,mock(),async()=>({...good,status:'unsure'})),/Inconclusive/)
})
test('mismatched browser build or repeated canvas cannot pass',async()=>{
 await assert.rejects(runVision(sample,mock({wrong:true}),async()=>good),/Incorrect browser build/)
 await assert.rejects(runVision(sample,mock({repeat:true}),async r=>r.image?bad:proposal),/Repeated screen/)
})
test('injections, invalid expressions and changes that break tests never deploy',async()=>{
 let n=0
 await assert.rejects(proposeVision(sample,[84,32],bad,{reason:'clip'},async()=>({
   diagnosis:'Sample',edits:[{target:'headingSize',expression:['fetch(1)','designSize * 0','designSize + zoom'][n++]}]
 })),/No valid model edit/)
 assert.equal(n,3)
})

for(const project of ['sunrise','atlas'])test('replay '+project+' model replies against both builds, screenshots and saved files',async()=>{
 const dir=fileURLToPath(new URL('../../projects/'+project+'/',import.meta.url))
 const sample=await loadProject(dir)
 const pixels=await Promise.all([0,1].map(i=>readFile(dir+'verified/screen-'+i+'.webp')))
 const report=JSON.parse(await readFile(dir+'verified/receipt.json','utf8'))
 const calls=[]
 for(const [i,a] of report.attempts.entries()){
   calls.push(a.review)
   if(report.batches[i]){
     assert.equal(report.batches[i].rejected.length,0)
     calls.push(report.batches[i].reply)
   }
 }
 let n=0
 const out=await runVision(sample,async spec=>{
   const row=report.attempts[n]
   assert.equal(row.source,await hash(spec.files))
   return {bytes:pixels[n++],row}
 },async request=>{
   const saved=calls.shift()
   return request.schema.properties.expression?{expression:saved.edits[0].expression}:saved
 },undefined,oracle,async()=>report.attempts[n-1].overlaps??[])
 assert.equal(calls.length,0)
 assert.equal(report.contract,out.report.contract)
 assert.equal(out.report.status,'rechecked')
 assert.deepEqual(out.report.batches,report.batches)
 for(const [i,row] of out.report.attempts.entries())assert.deepEqual(row.decision,report.attempts[i].decision)
 for(const [name,text] of Object.entries(out.files))assert.equal(text,(await readFile(dir+'verified/'+name,'utf8')).replaceAll('\r\n','\n'))
})

test('capture links are tied to one live authorized browser and previous job',async t=>{
 const root=await mkdtemp(join(tmpdir(),'shares-vision-'))
 let session={workspace24:true,canvas:true},allowed=true
 const hub=await workspace({dir:root,device:{label:'Fixture'},eligible:()=>({connected:session}),allowed:()=>allowed})
 t.after(async()=>{hub.close();await delay(150);await rm(root,{recursive:true,force:true,maxRetries:6})})
 const path=name=>join(root,'workspace',name+'.json')
 const state=async()=>JSON.parse(await readFile(path('state'),'utf8'))
 async function until(fn){
   for(let tick=0;tick<120;tick++){
     if(await fn())return
     await delay(100)
   }
   assert.fail('Timed out')
 }
 await until(async()=>{try{return !!(await state()).nonce}catch{return false}})
 const {nonce}=await state(),id=randomUUID()
 const start=(id,parent)=>writeMailbox(path('submit'),{nonce,id,at:Date.now(),spec:sample,parent},true)
 await start(id)
 await until(()=>hub.view(session).job?.stage==='offered')
 const send=(op,data={})=>hub.handle(session,{op,id,rev:0,...data})
 const task=await send('take')
 assert.equal(task.view,'canvas')
 assert.deepEqual(task.layers,sample.repair.layers)
 const {source,digest,values}=await oracle(task)
 await send('saved',{source})
 await send('built',{source,digest})
 await send('result',{values,digest,preview:'data:image/webp;base64,'+pixels[0].toString('base64')})
 assert.equal(hub.view(session).job.stage,'captured')
 session={...session}
 await start(randomUUID(),id)
 await until(async()=>{try{await readFile(path('submit'));return false}catch(e){return e.code==='ENOENT'}})
 assert.equal(hub.view(session).job.id,id)
 allowed=false
 await hub.revoke()
 await assert.rejects(submit(root,sample,'Fixture',()=>{},{nonce,id}),/permission/)
})
