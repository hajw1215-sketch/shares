import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {desk} from '../developer/desk.mjs'
import {reportTool} from '../developer/report-agent.mjs'
import {builds} from '../projects/cafe/pins.mjs'
const key=c=>createHash('sha256').update(c.repeat(64)).digest('hex')
test('café integration, automatic run across restart, device scope and revocation',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cafe-test-'))
  const device={label:'Lab',id:'a'.repeat(16),owner:'host',ai:true,auto:true,binding:'b'.repeat(64),operators:false}
  await writeFile(join(dir,'browsers.json'),JSON.stringify([{...device,fingerprint:key('c')},{...device,id:'d'.repeat(16),fingerprint:key('e')}]))
  const env={SHARES_REPORT_DEVICE:device.id,SHARES_CAFE:'1'}
  const engine={list:[{id:'llama'}],prepare:()=>async()=>({text:'{"amount":"quantity","layout":"fluid"}'})}
  let hub
  t.after(async()=>{hub?.close();await rm(dir,{recursive:true,force:true,maxRetries:3})})
  const open=async()=>{
    hub=await desk({dir,env,engine,identity:()=>device.binding,audit:{record:async()=>{}}})
    return connect('c')
  }
  async function connect(c){
    const {ticket}=await hub.guest({action:'resume',automatic:true},c.repeat(64))
    return async(data={})=>(await hub.guest({action:data.decision?'cafe':'status',...data},ticket)).cafe
  }
  let guest=await open()
  const tool=(name='cafe',args={})=>reportTool(dir,name,args)
  async function until(stage,id){
    for(let i=0;i<500;i++){
      const view=await guest()
      if(view?.job?.id===id&&view.job.stage===stage)return view
      await wait(60)
    }
    assert.fail('No '+stage)
  }
  await assert.rejects(tool('cafe',{path:'not-permitted'}))
  const other=await connect('e')
  const {id}=await tool()
  const req=await until('waiting',id)
  assert.equal(req.artifact,undefined)
  const approval={decision:'approve',id,stage:'waiting'}
  assert.equal(await other(),undefined)
  await assert.rejects(other(approval))
  await guest(approval)
  await assert.rejects(guest(approval))
  const reqAt=(stage,decision,extra={})=>guest({stage,id,decision,...extra})
  for(const [rev,stage] of ['build','rebuild'].entries()){
    await until(stage,id)
    await assert.rejects(reqAt(stage,'built',{hashes:builds[1-rev]}))
    await reqAt(stage,'built',{hashes:builds[rev]})
    const step=rev?'retest':'test'
    await assert.rejects(reqAt(step,'screen',{result:{width:768,content:768,total:11000,checks:Array(12).fill(true)}}))
    for(const width of [360,768,1080]){
      const place={op:'place',key:'order-1',cart:{bread:1,latte:1},coupon:true,total:6500}
      for(const request of [{op:'menu'},place,place,{op:'receipt',key:place.key}])
        await reqAt(step,'api',{request})
      const checks=Array(12).fill(true)
      checks[5]=!!rev
      checks[6]=!!rev||width>460
      const result={width,content:checks[6]?width:460,total:rev?11000:6500,checks}
      await assert.rejects(reqAt(step,'screen',{result:{...result,total:rev?6500:11000}}))
      await reqAt(step,'screen',{result})
      await assert.rejects(reqAt(step,'screen',{result}))
    }
  }
  const done=await until('verified',id)
  assert.deepEqual(done.job.results.map(r=>r.passed),[32,36])
  assert.equal(done.job.method,'local-model')
  assert.equal(done.interactive,true)
  hub.close()
  await wait(100)
  guest=await open()
  assert.equal((await guest()).granted,true)
  const next=await tool()
  const second=await until('build',next.id)
  assert.equal(second.job.priorApproval,true)
  const revoked=await guest({decision:'revoke'})
  assert.equal(revoked.granted,false)
  assert.equal(revoked.job.stage,'revoked')
  await assert.rejects(guest({decision:'source',stage:'revoked',id:next.id}))
  const third=await tool()
  await until('waiting',third.id)
  assert.equal((await tool('cafe_status')).job.id,third.id)
  await tool('cafe_cancel',{id:third.id})
  await until('cancelled',third.id)
})
