import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {repairWidth} from '../kiosk/width.mjs'
import {readyReceiver} from './trial.mjs'
import {inspect} from '../kiosk/boarding.mjs'
const run=JSON.parse(await readFile('assets/width-run.json','utf8'))
const engine=expression=>({list:[{id:'llama'}],prepare:()=>async()=>({text:JSON.stringify({expression})})})
test('rebuild the laptop measurement and local patch from the published receipt',async()=>{
 const [bad,good]=run.results
 assert.deepEqual(await repairWidth(engine('targetWidth'),bad,new AbortController().signal),run.policy)
 for(const [r,mode] of [[run.control,'fixed'],[bad,'fixed'],[good,'fit']]){
  const {passed,...sample}=r
  assert.deepEqual(inspect(sample,mode),r)
 }
 assert.equal(bad.target,good.target)
 assert.ok(!bad.passed&&good.passed&&run.control.passed)
})
test('refuse a hard-coded measurement or missing local model',async()=>{
 for(const e of [engine(String(run.results[0].target)),null])
  await assert.rejects(repairWidth(e,run.results[0],new AbortController().signal))
})
test('wait for compiler, reconnect before first send and reject stale parent',async()=>{
 const row={updated:Date.now(),client:true,connected:true,device:'sample',allowed:true,runner:'ready',health:'ready'}
 const states=[{connected:false},{runner:'waiting'},{runner:'starting'},{health:'pending'},{}]
 const receive=overrides=>readyReceiver(async()=>({...row,...overrides}),'sample',null,0)
 assert.deepEqual(await readyReceiver(async()=>({...row,...states.shift()}),'sample',null,1000,async()=>{}),row)
 assert.equal(states.length,0)
 for(const overrides of [{runner:'waiting'},{allowed:false},{device:'wrong'},{job:{active:true}},
  {runner:undefined,job:{stage:'cancelled',failure:'edit'},loads:{worker:0}}])await assert.rejects(receive(overrides))
 await assert.rejects(readyReceiver(async()=>row,'sample',{nonce:'old',id:'old'}))
})
