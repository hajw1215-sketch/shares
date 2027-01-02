import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {desk} from '../developer/desk.mjs'
import {reportTool,loadMailbox} from '../developer/report-agent.mjs'
const policy='browser-projects-v1'
const admin={name:'owner',role:'admin',mfa:true}
const grant={action:'labAccess',policy,enable:true}
const revoke={...grant,enable:false}
const status={action:'status'}
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'shares-lab-'))
  const records=[]
  let hub
  t.after(async()=>{hub?.close();await rm(dir,{recursive:true,force:true,maxRetries:5})})
  async function open(id){
    hub?.close()
    hub=await desk({dir,identity:()=>'b'.repeat(64),audit:{record:async(...args)=>records.push(args)},
      engine:{list:[{id:'llama'}]},env:{SHARES_REPORT_DEVICE:id,SHARES_DISPATCH:'1',SHARES_CHECKOUT:'1',SHARES_CAFE:'1'}})
  }
  await open()
  async function link(optIn=false,save=true,ai=true){
    const {pin,ticket}=await hub.guest({action:'new'})
    const guest=data=>hub.guest(data,ticket)
    const {id}=await hub.controller({action:'link',pin,label:'Lab',save,ai},admin,async()=>true)
    const {invite}=await guest(status)
    assert.equal(invite.labPolicy,save&&ai?policy:undefined)
    const accept={action:'accept',save,ai,automatic:true}
    await assert.rejects(guest({...accept,labPolicy:'future-v2'}))
    if(!save||!ai)await assert.rejects(guest({...accept,labPolicy:policy}))
    const {credential}=await guest({...accept,...(optIn?{labPolicy:policy}:{})})
    async function resume(){
      const r=await hub.guest({action:'resume',automatic:true},credential)
      return data=>hub.guest(data,r.ticket)
    }
    return {id,guest,resume}
  }
  const tool=(name,args={})=>reportTool(dir,name,args)
  async function until(name,stage,id){
    for(let i=0;i<250;i++){
      const row=await tool(name+'_status')
      if(row.job?.id===id&&row.job.stage===stage)return row
      await wait(40)
    }
    const actual=await tool(name+'_status')
    assert.fail(name+' '+stage+' observed '+JSON.stringify({stage:actual.job?.stage,same:actual.job?.id===id,connected:actual.connected,granted:actual.granted}))
  }
  return {open,link,tool,until,records,cafeState:()=>loadMailbox(join(dir,'report-agent','cafe.json')),permissions:(id,ai)=>hub.controller({action:'permissions',id,ai,operators:false},admin,async()=>true),
    saved:async()=>JSON.parse(await readFile(join(dir,'browsers.json'),'utf8'))}
}
test('registration opt-in survives restart, spans three runners and stops all on revoke',async t=>{
  const f=await fixture(t)
  const device=await f.link(true)
  const other=await f.link()
  assert.equal((await device.guest(status)).lab.enabled,true)
  await f.open(device.id)
  const guest=await device.resume(),stranger=await other.resume()
  assert.equal((await guest(status)).lab.enabled,true)
  assert.equal((await stranger(status)).lab,undefined)
  await assert.rejects(stranger(grant))
  await assert.rejects(stranger(revoke))
  await assert.rejects(guest({...revoke,extra:'no'}))
  await assert.rejects(guest(grant))
  const names=['checkout','cafe','dispatch']
  const ids=await Promise.all(names.map(async name=>(await f.tool(name)).id))
  const runs=await Promise.all(names.map((name,i)=>f.until(name,['first','build','first'][i],ids[i])))
  assert.ok(runs.every(r=>r.granted&&r.deviceApproval&&r.job.priorApproval&&r.job.deviceApproval))
  assert.ok((await guest(status)).dispatch.artifact)
  await guest(revoke)
  await Promise.all(names.map((name,i)=>f.until(name,'revoked',ids[i])))
  const row=await guest(status)
  assert.equal(row.lab.enabled,false)
  assert.equal(row.dispatch.artifact,undefined)
  assert.equal(row.cafe.granted,false)
  assert.equal(row.checkout.artifact,undefined)
  await assert.rejects(guest({action:'cafe',id:ids[1],stage:'build',decision:'source'}))
  await f.open(device.id)
  assert.equal((await (await device.resume())(status)).lab.enabled,false)
  assert.deepEqual(f.records.filter(v=>v[1]==='browser-lab-access').map(v=>v[3]),['registration','revoked'])
})
test('narrow consent stays narrow until a device opts in and disabling AI clears approval',async t=>{
  const f=await fixture(t)
  const device=await f.link()
  await f.open(device.id)
  const guest=await device.resume()
  assert.equal((await guest(status)).lab.enabled,false)
  await assert.rejects(guest({...grant,policy:'unknown'}))
  const updated=await guest({action:'status',cafeFrames:3})
  assert.equal(updated.lab.enabled,false)
  for(let i=0;i<100&&!(await f.cafeState()).freshFrames;i++)await wait(40)
  const info=await f.cafeState()
  assert.equal(info.freshFrames,true)
  assert.equal(info.kioskReady,true)
  assert.equal(info.deviceApproval,false)
  assert.equal(info.granted,false)
  const {id}=await f.tool('dispatch')
  await f.until('dispatch','waiting',id)
  await guest({action:'dispatch',id,stage:'waiting',decision:'approve'})
  const row=await guest(status)
  assert.equal(row.dispatch.granted,true)
  assert.equal(row.cafe.granted,false)
  assert.equal(row.lab.enabled,false)
  const {id:cafe}=await f.tool('cafe')
  await f.until('cafe','waiting',cafe)
  await guest(grant)
  const started=await f.until('cafe','build',cafe)
  assert.equal(started.job.priorApproval,false)
  assert.equal(started.job.deviceApproval,true)
  assert.equal((await f.saved())[0].dispatchScope,undefined)
  await guest(revoke)
  assert.equal((await guest(status)).dispatch.granted,false)
  await guest(grant)
  await f.permissions(device.id,false)
  assert.equal((await f.saved())[0].labAccess,undefined)
  await f.permissions(device.id,true)
  assert.equal((await guest(status)).lab.enabled,false)
})
test('temporary and AI-disabled connections cannot opt in',async t=>{
  const f=await fixture(t)
  for(const device of [await f.link(false,false),await f.link(false,true,false)]){
    assert.equal((await device.guest(status)).lab,undefined)
    await assert.rejects(device.guest(grant))
  }
})

test('a previous Moru receiver cannot consume the new pinned shop',async t=>{
  const f=await fixture(t)
  const device=await f.link(true)
  await f.open(device.id)
  const guest=await device.resume()
  await guest({...status,cafeFrames:2})
  const {id}=await f.tool('cafe')
  const row=await f.until('cafe','failed',id)
  assert.equal(row.job.reason,'outdated-receiver')
  assert.equal(row.job.results.length,0)
  await assert.rejects(guest({action:'cafe',id,stage:'failed',decision:'source'}))
})
