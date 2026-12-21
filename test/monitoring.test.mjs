import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { uptime,safeEvents } from '../field/uptime.mjs'
import { limits,recovery } from '../field/restart.mjs'
import { names,sample,watchPrograms,publicRows } from '../field/programs.mjs'
async function file(t) {
  const dir=await mkdtemp(join(tmpdir(),'shares-period-'))
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}))
  return join(dir,'programs.json')
}
test('rolling windows migrate minute data and expire at day, week and month boundaries',async t=>{
  const path=await file(t)
  const day=86400000
  const name='A.exe'
  await writeFile(path,JSON.stringify([[name,[[0,12,0,2],[1440,3,2,1]]]]))
  const u=await uptime(path,[name])
  u.add(name,'0',23*day)
  u.add(name,'?',29*day)
  u.add(name,'1',30*day)
  assert.deepEqual(u.report(name,30*day),[
    {up:1,down:0,unknown:0},{up:1,down:0,unknown:1},{up:4,down:3,unknown:2}])
  await u.flush(true)
  assert.deepEqual((await uptime(path,[name])).report(name,30*day),u.report(name,30*day))
})
test('timeline persists, de-duplicates consecutive observations and distinguishes launches from recovery',async t=>{
  const path=await file(t)
  const name='A.exe'
  const u=await uptime(path,[name])
  u.add(name,'1',100)
  const step=(kind,state)=>u.transition(name,100,kind,state).map(e=>e[1])
  step('running')
  step('hung')
  step('hung')
  step('stopped')
  step('stopped','launched')
  step('running','cooldown')
  assert.deepEqual(step('running'),['verified','launched','stopped','hung','running'])
  await u.flush(true)
  const reopened=await uptime(path,[name])
  assert.equal(reopened.transition(name,101,'running','armed').length,5)
  for(let i=0;i<20;i++)reopened.transition(name,i+120,i%2?'stopped':'running')
  assert.equal(reopened.transition(name,160,'running').length,12)
  assert.deepEqual(safeEvents([[2,'unexpected']]),[])
})
test('services remain read only and distinguish paused or missing from running',async t=>{
  for(const n of ['svc:*','svc:foo;bar','svc:','svc:..','svc:a\\b','svc:bad[0]']) assert.throws(()=>names([n]))
  const path=await file(t)
  await writeFile(path,JSON.stringify({programs:['svc:EventLog']}))
  let state='running'
  const w=await watchPrograms(path,()=>[{count:state==='running'?1:state==='missing'?-1:0,mib:0,service:state}])
  try {
    await w.tick()
    for (state of ['paused','stopped','pending','missing','running']) await w.tick()
    const [r]=publicRows(w.snapshot())
    assert.equal(r.restart,'off')
    assert.equal(r.history,'100??1')
    assert.equal(r.service,'running')
    assert.equal(r.timeline[0][1],'recovered')
    assert.deepEqual(r.periods[0],{up:2,down:2,unknown:2})
    assert.equal(r.policy,undefined)
  } finally {await w.close()}
})
test('policies are bounded and isolated by approved executable',async()=>{
  for (const args of [[1,1],[7,60],[2,0],[2,61],[2.5,5],[3,'5']]) assert.throws(()=>limits(...args))
  const launches=[]
  const step=recovery(async rule=>launches.push(rule.path))
  const a={path:'a',sha256:'x',misses:3,cooldown:1}
  const b={path:'b',sha256:'y',misses:2,cooldown:20}
  const live={count:1,match:true},missing={count:0}
  for (const app of [a,b]) {
    await step(app.path,app,live,0)
    await step(app.path,app,missing,10000)
    await step(app.path,app,missing,20000)
  }
  assert.deepEqual(launches,['b'])
  await step('a',a,missing,30000)
  assert.deepEqual(launches,['b','a'])
  for(const app of [a,b]) {
    await step(app.path,app,live,40000)
    for(const at of [90000,100000,110000])await step(app.path,app,missing,at)
  }
  assert.deepEqual(launches,['b','a','a'])
})
test('Windows service probe reads the event log service without changing its state',{skip:process.platform!=='win32'},async()=>{
  const [live,missing]=await sample(['svc:EventLog','svc:ShareSTestAbsentService9391'])
  assert.equal(live.service,'running')
  assert.equal(missing.service,'missing')
})
