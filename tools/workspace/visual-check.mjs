import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {writeMailbox} from '../../developer/report-agent.mjs'
import {loadProject,checkProject} from './project.mjs'
import {workspace,oracle} from './host.mjs'
import {analyze,previewBytes} from './screen.mjs'
import {applySet,plan,trace,bindings} from './visual.mjs'
import {replayVisual} from './replay-visual.mjs'

const root=name=>fileURLToPath(new URL('../../projects/'+name+'/',import.meta.url))
const poster=root('afterglow/visual'),bars=root('meter-board')
const image=async(dir,i)=>'data:image/webp;base64,'+(await readFile(join(dir,'verified','screen-'+i+'.webp'))).toString('base64')
const receipt=async dir=>JSON.parse(await readFile(join(dir,'verified','receipt.json'),'utf8'))
const j=await loadProject(poster),chart=await loadProject(bars)
const mock=callback=>({list:[{id:'llama',model:'fixture'}],prepare:({input})=>async()=>({text:JSON.stringify(await callback(input))})})

test('replay exact model edits, build hashes, raw canvas pixels and host checks',async()=>{
 for(const [dir,amount] of [[poster,3],[bars,2],[root('night-express'),2]]){
   const output=await replayVisual(dir,join(dir,'verified'))
   assert.equal(output.changes,amount)
   assert.equal(output.files,2)
 }
})
test('reject stale or duplicate edits without mutating any original file',async()=>{
 const {edits}=(await receipt(poster)).batch
 const original=structuredClone(j.files)
 assert.throws(()=>applySet(j.files,[edits[0],edits[0]]))
 assert.throws(()=>applySet(j.files,[...edits.slice(0,2),{...edits[2],before:'outdated'}]))
 assert.deepEqual(j.files,original)
 assert.notEqual(applySet(j.files,edits)['fit.ts'],j.files['fit.ts'])
})
test('reject unsupported frames, off-canvas checks and missing visual assertions',async()=>{
 const data=await image(poster,0)
 assert.throws(()=>previewBytes('data:image/png;base64,AA=='))
 assert.throws(()=>previewBytes(data.slice(0,-6)))
 const b=previewBytes(data)
 b.writeUInt16LE(8000,b.indexOf('VP8 ')+14)
 assert.throws(()=>previewBytes('data:image/webp;base64,'+b.toString('base64')))
 assert.throws(()=>checkProject({...chart,repair:{...chart.repair,requirements:[]}}))
 const invalid=structuredClone(j)
 invalid.repair.regions[0].box[0]=-2
 assert.throws(()=>checkProject(invalid))
 const bad=await analyze(data,j.repair.regions)
 assert.equal(bad.passed,false)
 assert.equal(bad.observations[2].passed,true)
 assert.equal((await analyze(await image(poster,1),j.repair.regions)).passed,true)
})
test('tracing is independent of paths and never submits diagnostic builds',async()=>{
 const local=structuredClone(j)
 local.files['grid.ts']=local.files['layout.ts']
 delete local.files['layout.ts']
 local.files[local.entry]=local.files[local.entry].replace('./layout','./grid')
 const results=await oracle(local)
 const suspects=await trace(local,results.values,oracle,new AbortController().signal)
 assert.equal(suspects.find(t=>t.rows.includes(4)).file,'grid.ts')
 assert.equal(suspects.find(t=>t.rows.includes(8)).name,'capacity')
 const ctrl=new AbortController()
 ctrl.abort()
 await assert.rejects(trace(local,results.values,oracle,ctrl.signal),/abort/i)
})
test('screen alone triggers changes and an independent failure blocks deployment',async()=>{
 const observed=(await oracle(chart)).values
 const frame=await analyze(await image(bars,0),chart.repair.regions)
 assert.ok(chart.expected.every((n,i)=>n===null||n===observed[i]))
 const model=mock(input=>{
   assert.match(input,/Device screen:/)
   assert.match(input,/pixels \(fail\)/)
   return {expression:input.includes('function usage')?'Math.min(requested, maximum)':'total - used'}
 })
 const run=spec=>plan(spec,observed,frame,model,oracle,new AbortController().signal)
 const result=await run(chart)
 assert.equal(result.decisions.length,2)
 assert.ok(result.decisions.every(d=>d.trigger==='screen'))
 const bad=structuredClone(chart)
 bad.repair.holdout[0].expected++
 await assert.rejects(run(bad),/Combined checks failed/)
})

test('custom layouts bind only known numeric outputs with text or rectangles',()=>{
 const layer=['rect','#456789',12,40,'$0',18]
 assert.deepEqual([...bindings([layer],1)],[0])
 for(const bad of [['html',...layer.slice(1)],['rect','red',1,1,'$0',2],['text','#ffffff',1,1,'$0','x'.repeat(60)],['rect','#aabbcc',0,0,'$1',10]])
   assert.throws(()=>bindings([bad],1))
})

test('send one complete revision, reject old deliveries and refuse stale pixels',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'shares-visual-'))
 const session={workspace24:true,charts:true}
 const engine=mock(input=>({expression:input.includes('function usage')?'Math.min(requested, maximum)':'total - used'}))
 const hub=await workspace({dir,device:{label:'Fixture'},eligible:()=>({connected:session}),allowed:()=>true,engine})
 t.after(async()=>{hub.close();await delay(150);await rm(dir,{recursive:true,force:true,maxRetries:6})})
 const path=file=>join(dir,'workspace',file+'.json')
 async function until(fn){
   for(let i=0;i<300;i++){
     if(await fn())return
     await delay(90)
   }
   assert.fail('Timeout waiting for '+JSON.stringify(hub.view(session)))
 }
 let nonce
 await until(async()=>{
   try{nonce=JSON.parse(await readFile(path('state'),'utf8')).nonce;return !!nonce}catch{return false}
 })
 const id=randomUUID()
 const job=()=>hub.view(session).job
 await writeMailbox(path('submit'),{id,nonce,at:Date.now(),spec:chart},true)
 const old=await image(bars,0)
 for(const round of [0,1]){
   await until(()=>job()?.stage==='offered')
   const delivery=job().id
   const send=(op,data={})=>hub.handle(session,{op,id:delivery,rev:0,...data})
   if(round){
     assert.notEqual(delivery,id)
     await assert.rejects(hub.handle(session,{op:'take',id,rev:0}))
   }
   await assert.rejects(hub.handle({...session},{op:'take',id:delivery,rev:0}))
   const task=await send('take')
   assert.equal(task.edit,null)
   assert.equal(task.view,'bars')
   assert.equal(['quota.ts','remaining.ts'].filter(k=>task.files[k]!==chart.files[k]).length,round*2)
   const {source,digest,values}=await oracle(task)
   assert.equal(task.base,source)
   await send('saved',{source})
   await send('built',{source,digest})
   await send('result',{values,digest,preview:old})
 }
 assert.equal(job().stage,'stale-screen')
 await assert.rejects(readFile(path(id+'-files')),e=>e.code==='ENOENT')
})

test('a custom canvas can fail even when every numeric assertion passes',async()=>{
 const dir=root('night-express'),spec=await loadProject(dir)
 const {attempts,batch}=await receipt(dir)
 assert.deepEqual(attempts.map(a=>a.passed),[2,2])
 assert.deepEqual(batch.decisions.map(d=>d.trigger),['screen','screen'])
 const before=await analyze(await image(dir,0),spec.repair.regions)
 const after=await analyze(await image(dir,1),spec.repair.regions)
 assert.deepEqual(before.observations.map(x=>x.passed),[false,false,false,true])
 assert.ok(after.passed)
})
