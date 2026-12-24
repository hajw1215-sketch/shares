import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {desk} from '../developer/desk.mjs'
import {reportTool} from '../developer/report-agent.mjs'
import {sources,compileDispatch,repairDispatch} from '../developer/dispatch-build.mjs'
import {evaluate,oracle,schedule,pins} from '../docs/dispatch-worker.js'
const key=c=>createHash('sha256').update(c.repeat(64)).digest('hex')
test('independent schedule oracle includes empty schedules, ties and turnaround',()=>{
  // In case 5, orders 0 and 2 fit with a one-minute gap. Net income is 70 + 15.
  assert.deepEqual([0,1,2,3,4,5].map(i=>oracle(schedule(i))),[65,160,0,150,0,85])
  assert.equal(oracle([0,[[5,10,20,0],[0,5,10,0]]]),30)
  assert.equal(oracle([1,[[5,10,20,0],[0,5,10,0]]]),20)
})
test('planner build reproducibility, pinned bytes and bounded fallback',async()=>{
  const files=await sources()
  const first=await compileDispatch(files)
  assert.equal(first.digest,pins.first)
  await assert.rejects(evaluate({...first,bytes:'AQID'},'first'))
  await assert.rejects(evaluate(first,'retry'))
  const observed=await evaluate(first,'first')
  assert.equal(observed.passed,1)
  const invalid={list:[{id:'llama'}],prepare:()=>async()=>({text:'{"profit":"bad","boundary":"wrong"}'})}
  const result=await repairDispatch(files,observed,invalid,new AbortController().signal)
  assert.equal(result.method,'bounded-search')
  assert.equal(result.artifact.digest,pins.fixed)
  assert.equal(result.result.passed,96)
})
test('project approval, automatic run across restart, device scope and revocation',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dispatch-test-'))
  const device={label:'Lab',id:'a'.repeat(16),owner:'host',ai:true,auto:true,binding:'b'.repeat(64),operators:false}
  await writeFile(join(dir,'browsers.json'),JSON.stringify([{...device,fingerprint:key('c')},{...device,id:'d'.repeat(16),fingerprint:key('e')}]))
  const env={SHARES_REPORT_DEVICE:device.id,SHARES_DISPATCH:'1'}
  const engine={list:[{id:'llama'}],prepare:()=>async()=>({text:'{"profit":"subtract","boundary":"inclusive"}'})}
  let hub
  t.after(async()=>{hub?.close();await rm(dir,{recursive:true,force:true,maxRetries:3})})
  const open=async()=>{
    hub=await desk({dir,env,engine,identity:()=>device.binding,audit:{record:async()=>{}}})
    return connect('c')
  }
  async function connect(c){
    const {ticket}=await hub.guest({action:'resume',automatic:true},c.repeat(64))
    return async(data={})=>(await hub.guest({action:data.decision?'dispatch':'status',...data},ticket)).dispatch
  }
  let guest=await open()
  const tool=(name='dispatch',args={})=>reportTool(dir,name,args)
  async function until(stage,id){
    for(let i=0;i<500;i++){
      const view=await guest()
      if(view?.job?.id===id&&view.job.stage===stage)return view
      await wait(60)
    }
    assert.fail('No '+stage)
  }
  await assert.rejects(tool('dispatch',{path:'not-permitted'}))
  const other=await connect('e')
  const {id}=await tool()
  const req=await until('waiting',id)
  assert.equal(req.artifact,undefined)
  const approval={decision:'approve',id,stage:'waiting'}
  assert.equal(await other(),undefined)
  await assert.rejects(other(approval))
  await guest(approval)
  await assert.rejects(guest(approval))
  for(const stage of ['first','retry','stress']){
    const {artifact}=await until(stage,id)
    const body={decision:'result',stage,id,digest:artifact.digest,result:await evaluate(artifact,stage)}
    await assert.rejects(guest({...body,digest:'invalid'}))
    await guest(body)
    await assert.rejects(guest(body))
  }
  const done=await until('verified',id)
  assert.deepEqual(done.job.results.map(r=>r.passed),[1,96,4096])
  assert.equal(done.job.method,'local-model')
  assert.equal(done.job.results[2].subsets,16777216)
  hub.close()
  await wait(100)
  guest=await open()
  assert.equal((await guest()).granted,true)
  const next=await tool()
  const second=await until('first',next.id)
  assert.equal(second.job.priorApproval,true)
  const revoked=await guest({decision:'revoke'})
  assert.equal(revoked.granted,false)
  assert.equal(revoked.job.stage,'revoked')
  assert.equal(revoked.artifact,undefined)
  const third=await tool()
  await until('waiting',third.id)
  await tool('dispatch_cancel',{id:third.id})
  await until('cancelled',third.id)
})
