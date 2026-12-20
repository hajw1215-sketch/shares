import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,rm,readFile,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { planner } from '../developer/planner.mjs'
import { journal } from '../developer/audit.mjs'
import { standalone } from '../tools/offline.mjs'
import { runInNewContext } from 'node:vm'

async function setup(t) {
  const dir=await mkdtemp(join(tmpdir(),'shares-plan-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const audit=await journal(dir)
  const id='deadbeef', digest='f'.repeat(64)
  const source={id,site:'East',pin:id.repeat(8),deploy:true,update:{revision:'next',digest}}
  let clock=1000,owner='admin-identity',runs=0
  const item={id,from:null,previous:null,target:'next',digest}
  const plan={action:'schedule',site:'East',at:2000,items:[item]}
  const start=async()=>{
    const service=await planner({
      dir,audit,now:()=>clock,sources:[source],busy:new Set(),closing:()=>false,
      devices:[{get:()=>({state:'idle',active:null,digest:null})}],
      access:{current:async()=>true,adminId:()=>owner},
      performer:({authorized})=>async()=>{assert.ok(await authorized());runs++;return 'verified'}
    })
    return {...service,run:body=>service.change('admin',body,async()=>true)}
  }
  return {source,dir,start,item,plan,runs:()=>runs,time:n=>clock=n,revoke:()=>owner='recreated'}
}

test('plans persist, dispatch once and withhold identity and full pairing pins from the browser',async t=>{
  const f=await setup(t), app=await f.start()
  await assert.rejects(app.run({...f.plan,items:[f.item,f.item]}))
  await assert.rejects(app.run({...f.plan,at:50}))
  await assert.rejects(app.run({...f.plan,at:31*86400000}))
  await assert.rejects(app.run({...f.plan,items:[{...f.item,digest:'different'}]}))
  await assert.rejects(app.run({...f.plan,site:'Not East'}))
  const rows=await app.run(f.plan)
  assert.doesNotMatch(JSON.stringify(rows),/admin-identity|deadbeefdeadbeef/)
  const after=await f.start()
  await after.tick()
  assert.equal(f.runs(),0)
  f.time(2001)
  await Promise.all([after.tick(),after.tick()])
  assert.equal(after.list()[0].state,'verified')
  await (await f.start()).tick()
  assert.equal(f.runs(),1)
})

for (const [reason,state] of Object.entries({move:'review',pin:'review',revoke:'denied',expire:'expired',cancel:'cancelled',interrupt:'unconfirmed'})) {
  test('avoid unattended dispatch after '+reason,async t=>{
    const f=await setup(t), app=await f.start()
    const [{id}]=await app.run(f.plan)
    if (reason==='move') {
      await app.run({action:'move',site:'부산 1',ids:[f.item.id]})
      f.source.site='East'
    }
    if (reason==='pin') f.source.pin='changed'
    if (reason==='revoke') f.revoke()
    if (reason==='cancel') await app.run({action:'cancel',id})
    if (reason==='interrupt') {
      const path=join(f.dir,'schedules.json')
      const disk=JSON.parse(await readFile(path))
      disk.jobs[0].state='running'
      await writeFile(path,JSON.stringify(disk))
    }
    f.time(reason==='expire' ? 302001:2000)
    const after=await f.start()
    await after.tick()
    assert.equal(after.list()[0].state,state)
    assert.equal(f.runs(),0)
    if (reason==='move') assert.equal(f.source.site,'부산 1')
  })
}

test('offline demo runs a scheduled build and keeps its rollback option after a simulated restart',async()=>{
  const page=await standalone()
  const js=[...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n')
  let clock=100
  const fleet=runInNewContext(js.replace(/startConsole\(\)\s*$/, 'browserFleet(samples)'),{atob,Date:{now:()=>clock}})
  const [d]=fleet.read()
  const item={id:d.id,from:d.active,previous:d.digest,target:d.update.revision,digest:d.update.digest}
  fleet.plan({action:'move',site:'서울',ids:[d.id]})
  fleet.plan({action:'schedule',site:'서울',at:101,items:[item]})
  clock=102
  assert.equal(fleet.read()[0].active,'repaired')
  fleet.restart(d.id)
  assert.equal(fleet.read()[0].prior.revision,d.active)
  assert.equal(fleet.read()[0].versions[0].change,'restart')
  assert.equal(fleet.plan()[0].state,'verified')
})
