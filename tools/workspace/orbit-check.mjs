import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import {buttonFrom,folder,testOrbit,repair} from './orbit.mjs'
import {replay} from './replay-orbit.mjs'
import {loadProject,checkProject} from './project.mjs'
import {transition,oracle} from './host.mjs'
import {orbit} from './bundle.mjs'

const spec=await loadProject(folder)
const data=file=>readFile(join(folder,'verified',file))
const report=JSON.parse(await data('receipt.json'))
const {version:app}=await orbit()
test('replay the laptop sequence, repair and independent builds',async()=>{
 assert.deepEqual(await replay(),{status:'repaired',frames:5,buttons:['Duo','Duo','Confirm'],checks:11})
 assert.equal(report.steps[1].interaction.total,14)
 assert.equal(report.steps[3].interaction.total,24)
 assert.equal(report.steps[4].interaction.page,'booked')
})
test('no selectors, clicks outside the active React controls or changes to the fixture contract',()=>{
 assert.equal(buttonFrom('duo',['Duo','Back']),'Duo')
 for(const v of ['#wsOff','Restart','Duo;Back','Duo button','Confirm','',null])
   assert.throws(()=>buttonFrom(v,['Solo','Duo','Crew']))
 for(const repair of [{...spec.repair,button:'wsOff'},{...spec.repair,url:'https://example.org'}, {...spec.repair,app:'other'}])
   assert.throws(()=>checkProject({...spec,repair}))
 assert.throws(()=>checkProject({...spec,expected:[0,0,0,0]}))
})
test('only a correctly priced review can issue a sample booking',()=>{
 const pick=transition(null,null,[])
 const invalid=transition(pick,'Duo',[13,14,16])
 assert.throws(()=>transition(invalid,'Confirm',[]))
 assert.throws(()=>transition(pick,'Confirm',[]))
 assert.deepEqual(transition(invalid,'Back',[]),{...pick,button:'Back'})
 for(const button of pick.buttons){
   const review=transition(pick,button,[12,24,48])
   const pass=transition(review,'Confirm',[])
   assert.equal(pass.total,12*pass.seats)
   assert.equal(transition(pass,'Restart',[]).page,'pick')
 }
})

test('model sees only image and task, and inconsistent evidence fails closed',async()=>{
 for(const fault of ['target','screen','click','price','label','finish']){
   let n=0
   const capture=async()=>{
     const row=structuredClone(report.steps[n++])
     const bytes=await data(row.frame)
     if(fault==='screen'&&n===1)row.canvas='0'.repeat(64)
     if(fault==='click'&&n===2)row.interaction.button='Crew'
     return {bytes,row}
   }
   const ask=async request=>{
     if(!request.image)return report.fix.answer
     assert.doesNotMatch(request.prompt,/Duo|Booked|Confirm|pricing|Studio|\.ts|14|24/)
     const answer={...report.steps[n-1].response}
     if(fault==='target'&&n===1)answer.button='Solo'
     if(fault==='price'&&n===2)answer.total=24
     if(fault==='label'&&n===4)answer.button='Back'
     if(fault==='finish'&&n===5)answer.heading='Moonrise'
     return answer
   }
   await assert.rejects(testOrbit({spec,app,guests:2,capture,ask}),{
     target:/different party/,screen:/image mismatch/,click:/Click receipt/,price:/Visual amount/,
     label:/did not choose/,finish:/Booking not verified/
   }[fault])
   assert.equal(n,{target:1,screen:1,click:2,price:2,label:4,finish:5}[fault])
 }
})
test('reject constant and injected proposals and retain the original project',async()=>{
 const initial=structuredClone(spec)
 const compiled=await oracle(spec)
 let n=0
 await assert.rejects(repair(spec,compiled,report.fix.bad,async()=>({
   expression:['24','fetch(1)','ticketPrice + guests'][n++]
 })),/No safe passing/)
 assert.equal(n,3)
 assert.deepEqual(spec,initial)
})
