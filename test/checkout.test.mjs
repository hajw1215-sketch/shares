import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {desk,portal} from '../developer/desk.mjs'
import {reportTool} from '../developer/report-agent.mjs'
import {createCheckout} from '../developer/checkout.mjs'
import {runPrices} from '../developer/checkout-build.mjs'
const audit={record:async()=>{}}
const device={id:'a'.repeat(16),label:'Lab',owner:'host',auto:true,ai:true,operators:false,binding:'b'.repeat(64)}
const fingerprint=c=>createHash('sha256').update(c.repeat(64)).digest('hex')
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'shares-checkout-'))
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}))
  return {dir,tool:(action='checkout_status',data)=>reportTool(dir,action,data)}
}
async function waitFor(read,stage){
  for(let i=0;i<100;i++){
    const job=await read()
    if(job?.stage===stage)return job
    await wait(30)
  }
  assert.fail('Expected '+stage)
}
function consent({id,stage}){
  return {action:'checkout',id,stage,decision:'approve'}
}
function result({id,stage,artifact},values=runPrices(artifact)){
  return {action:'checkout',id,stage,decision:'result',digest:artifact.digest,values}
}
test('registered browser, one approval, same tests on both builds and matching receipts',async t=>{
  const {dir,tool}=await fixture(t)
  await writeFile(join(dir,'browsers.json'),JSON.stringify([{...device,fingerprint:fingerprint('c')},
    {...device,id:'b'.repeat(16),fingerprint:fingerprint('d')}]))
  const hub=await desk({dir,identity:()=>device.binding,audit,env:{SHARES_REPORT_DEVICE:device.id,SHARES_CHECKOUT:'1',SHARES_GUEST_AI_ONLY:'1'}})
  const app=await portal(hub)
  t.after(()=>{app.close();hub.close()})
  const policy=async path=>(await fetch(app.url+path)).headers.get('content-security-policy')
  assert.doesNotMatch(await policy('/'),/unsafe-eval/)
  assert.match(await policy('/checkout-worker.js'),/connect-src 'none'/)
  const connect=async c=>{
    const {ticket}=await hub.guest({action:'resume',automatic:true},c.repeat(64))
    return data=>hub.guest(data,ticket)
  }
  const guest=await connect('c'),other=await connect('d')
  const read=async()=>(await guest({action:'status'})).checkout
  await assert.rejects(tool('checkout',{code:'invalid'}))
  const {id}=await tool('checkout')
  const offer=await waitFor(read,'waiting')
  assert.equal(offer.id,id)
  assert.equal(offer.artifact,undefined)
  assert.equal((await other({action:'status'})).checkout,undefined)
  await assert.rejects(other(consent(offer)))
  await assert.rejects(guest({...consent(offer),extra:1}))
  const {checkout:first}=await guest(consent(offer))
  await assert.rejects(guest(consent(offer)))
  await assert.rejects(guest(result(first,[1,2])))
  await assert.rejects(guest({...result(first),digest:'x'}))
  await guest(result(first))
  await assert.rejects(guest(result(first)))
  const retry=await waitFor(read,'retry')
  assert.notEqual(retry.artifact.digest,first.artifact.digest)
  const {checkout:done}=await guest(result(retry))
  assert.equal(done.stage,'verified')
  assert.equal(done.artifact,undefined)
  assert.deepEqual(done.results.map(row=>row.passed),[2,8])
  const receipt=JSON.parse(await readFile(join(dir,'report-agent','checkout-'+id+'.json')))
  assert.deepEqual(receipt,(await tool()).job)
  const build=JSON.parse(await readFile(join(dir,'report-agent','build-'+id+'.json')))
  assert.match(build.original,/i32.add/)
  assert.match(build.corrected,/i32.sub/)
  assert.equal(build.digest,retry.artifact.digest)
  await assert.rejects(guest(result(retry)))
})
test('an embedded host model can propose a fix only after the browser returns its failures',async t=>{
  const {dir,tool}=await fixture(t)
  const inputs=[]
  const projectEngine={list:[{id:'llama'}],prepare:({input})=>async()=>{
    inputs.push(input)
    return {text:JSON.stringify({op:'sub',floor:true})}
  }}
  await writeFile(join(dir,'browsers.json'),JSON.stringify([{...device,fingerprint:fingerprint('c')}]))
  const hub=await desk({dir,identity:()=>device.binding,audit,env:{
    SHARES_REPORT_DEVICE:device.id,SHARES_CHECKOUT:'1',projectEngine
  }})
  t.after(()=>hub.close())
  const {ticket}=await hub.guest({action:'resume',automatic:true},'c'.repeat(64))
  const guest=data=>hub.guest(data,ticket)
  const read=async()=>(await guest({action:'status'})).checkout
  await tool('checkout')
  const offer=await waitFor(read,'waiting')
  const {checkout:first}=await guest(consent(offer))
  assert.equal(inputs.length,0)
  await guest(result(first))
  const retry=await waitFor(read,'retry')
  assert.equal(inputs.length,1)
  assert.match(inputs[0],/Failed tests from the second computer/)
  const {checkout:done}=await guest(result(retry))
  assert.equal(done.stage,'verified')
  assert.equal(done.repair.method,'local-model')
})
async function local(t){
  const {dir,tool}=await fixture(t)
  let time=Date.now(),room={}
  const runner=await createCheckout({dir,device,audit,now:()=>time,eligible:()=>room&&{connected:room}})
  t.after(()=>runner.close())
  const {id}=await tool('checkout')
  await runner.tick()
  const view=()=>runner.view(room)
  return {id,runner,tool,view,pass:data=>runner.handle(room,data),advance:n=>time+=n,replace:r=>room=r}
}
test('a mismatching result runs a separate baseline and cannot count as a repair',async t=>{
  const {view,pass}=await local(t)
  const {checkout:first}=await pass(consent(view()))
  await pass(result(first))
  const retry=await waitFor(view,'retry')
  const {checkout:base}=await pass(result(retry,Array(8).fill(0)))
  assert.equal(base.stage,'baseline')
  assert.equal((await pass(result(base))).checkout.stage,'restored')
})
test('worker errors stop after one baseline check',async t=>{
  const {view,pass}=await local(t)
  await pass(consent(view()))
  await pass(result(view(),null))
  assert.equal(view().stage,'baseline')
  await pass(result(view(),null))
  assert.equal(view().stage,'failed')
})
for(const scenario of ['revoked','disconnected','expired','cancelled']){
  test('checkout stops on '+scenario,async t=>{
    const {id,runner,tool,view,pass,advance,replace}=await local(t)
    await pass(consent(view()))
    const before=view()
    if(scenario==='revoked')replace(null)
    if(scenario==='disconnected')replace({})
    if(scenario==='expired')advance(120001)
    if(scenario==='cancelled')await tool('checkout_cancel',{id})
    await runner.tick()
    assert.equal((await tool()).job.stage,scenario)
    await assert.rejects(pass(result(before)))
  })
}

for(const interruption of ['first','repairing','retry','changed device','revoked','deadline','mismatched sample','cancel']){
  test('restart during approved checkout · '+interruption,async t=>{
    const {dir,tool}=await fixture(t)
    let time=Date.now(),room={},enabled=true
    const opts={dir,device,audit,now:()=>time,eligible:()=>({connected:room}),trusted:()=>enabled,automatic:()=>true}
    const engine={list:[{id:'llama'}],prepare:()=>async signal=>new Promise((_,reject)=>{
      if(signal.aborted)reject(Error())
      else signal.addEventListener('abort',()=>reject(Error()),{once:true})
    })}
    const before=await createCheckout({...opts,engine:interruption==='retry'?undefined:engine})
    t.after(()=>before.close())
    const {id}=await tool('checkout')
    await before.tick()
    const first=before.view(room)
    if(interruption!=='first')await before.handle(room,result(first))
    if(interruption==='retry')await waitFor(()=>before.view(room),'retry')
    before.close()
    const old=room
    room=null
    if(interruption==='changed device')opts.device={...device,binding:'new'}
    if(interruption==='revoked')enabled=false
    if(interruption==='deadline')time+=120001
    if(interruption==='cancel')await tool('checkout_cancel',{id})
    if(interruption==='mismatched sample'){
      const path=join(dir,'report-agent','checkout.json')
      const data=JSON.parse(await readFile(path))
      data.job.results[0].values[0]++
      await writeFile(path,JSON.stringify(data))
    }
    const after=await createCheckout(opts)
    t.after(()=>after.close())
    time+=1000;room={}
    await after.tick()
    assert.equal(after.view(old),undefined)
    if(interruption==='cancel'){assert.equal((await tool()).job.stage,'cancelled');return}
    if(!['first','repairing','retry'].includes(interruption)){
      assert.equal(after.view(room),undefined);return
    }
    if(interruption==='first')await after.handle(room,result(after.view(room)))
    const retry=await waitFor(()=>after.view(room),'retry')
    assert.equal(retry.id,id)
    assert.equal(retry.expires,first.expires)
    await after.handle(room,result(retry))
    const completed=(await tool()).job
    assert.equal(completed.stage,'verified')
    assert.equal(completed.reconnects,1)
    assert.equal(completed.hostRestarts,1)
    assert.deepEqual(completed.results.map(r=>r.passed),[2,8])
  })
}
test('only the new saved browser session can submit after reconnect',async t=>{
  const {dir,tool}=await fixture(t)
  let room={}
  const old=room
  const runner=await createCheckout({dir,device,audit,eligible:()=>({connected:room}),trusted:()=>true,automatic:()=>true})
  t.after(()=>runner.close())
  await tool('checkout')
  await runner.tick()
  const first=runner.view(old)
  room=null;await runner.tick()
  room={};await runner.tick()
  await assert.rejects(runner.handle(old,result(first)))
  await runner.handle(room,result(first))
  assert.equal((await tool()).job.reconnects,1)
  await waitFor(()=>runner.view(room),'retry')
})
