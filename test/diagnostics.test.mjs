import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,readFile,readdir,rm,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { measure,archive,logClue,classify,capture } from '../field/diagnostics.mjs'
import { recovery,limits } from '../field/restart.mjs'
import { publicRows,watchPrograms } from '../field/programs.mjs'
import { programAlerts } from '../developer/program-alerts.mjs'
import { formatAlert } from '../docs/fleet.js'

async function temp(t) {
  const dir=await mkdtemp(join(tmpdir(),'shares-evidence-'))
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5}))
  return dir
}

test('total processor time is normalized, requires three intervals and resets on churn',()=>{
  let prior
  const next=(i,identity='one',mib=1200)=>prior=measure({count:1,stamp:i*10000,work:i*38000,cores:4,identity,mib},prior)
  assert.equal(next(0).cpu,null)
  assert.equal(next(1).cpu,95)
  assert.equal(next(2).pressure,'memory')
  assert.equal(next(3).pressure,'both')
  assert.equal(next(4,'two',50).cpu,null)
  assert.equal(next(5,'two',50).pressure,'cpu')
  assert.equal(next(6,'two',50).pressure,'cpu')
  assert.equal(next(7,'two',50).pressure,'cpu')
  assert.equal(next(20,'two',50).cpu,null)
  assert.equal(measure(null,prior).pressure,'cpu')
  assert.equal(next(21,'two',50).pressure,'cpu')
  assert.equal(measure({count:0},prior).pressure,null)
  assert.equal(measure({count:1,stamp:220000,identity:'two',work:21*38000,mib:50,cores:4},prior).pressure,null)
})

test('watcher isolates local fields, keeps availability separate and records pressure transitions',async t=>{
  const file=join(await temp(t),'programs.json')
  await writeFile(file,'{"programs":["App.exe"]}')
  let mib=2000
  const w=await watchPrograms(file,()=>[{count:1,mib,window:true,pid:901,identity:'secret',image:'secret'}])
  try {
    for(let i=0;i<4;i++) await w.tick()
    const [r]=w.snapshot()
    assert.equal(r.vitals.pressure,'memory')
    assert.equal(r.stats.down,0)
    assert.equal(r.timeline.filter(x=>x[1]==='memory').length,1)
    r.vitals.image='secret'
    r.vitals.clue='secret'
    r.vitals.frame='secret'
    r.vitals.cpu=999
    const rows=publicRows([r])
    assert.equal(rows[0].vitals.cpu,null)
    assert.ok(!JSON.stringify(rows).includes('secret'))
    mib=40
    await w.tick()
    assert.equal(w.snapshot()[0].timeline[0][1],'normal')
  } finally {await w.close()}
})

test('log clues prefer the latest recognized line and ignore unknown content',()=>{
  for (const [s,key] of [['permission denied','denied'],['ETIMEDOUT','timeout'],['OutOfMemoryException','oom'],
    ['enospc','disk'],['ECONNRESET','network'],['Unhandled exception','crash']]) assert.equal(classify('fatal error\n'+s),key)
  assert.equal(classify('fatal error\n'+'hello\n'.repeat(202)),'unclassified')
  assert.equal(classify('token=secret'),'unclassified')
})
test('local log analysis is bounded by extension, bytes and freshness',{skip:process.platform!=='win32'},async t=>{
  const path=join(await temp(t),'test.log')
  await writeFile(path,'fatal error\n'+'x'.repeat(40000))
  assert.equal(await logClue(path,Date.now()),'unclassified')
  await writeFile(path,'token=secret\nout of memory')
  assert.equal(await logClue(path,Date.now()),'oom')
  assert.equal(await logClue(path,Date.now()+310000),'stale')
  await writeFile(path+'.env','access denied')
  assert.equal(await logClue(path+'.env',Date.now()),'unreadable')
})
test('window capture is off by default and refuses missing or ambiguous processes',async()=>{
  for (const [config,row] of [[{},{}],[{capture:true},{count:2,window:true}],[{capture:true},{count:0}]])
    await assert.rejects(capture(config,row),/No unique window/)
})
test('only the latest twenty incident records are retained, other files stay intact',async t=>{
  const dir=await temp(t)
  await writeFile(join(dir,'policy.json'),'{}')
  for(let i=0;i<23;i++) await archive(dir,{at:1711000000000+i,issue:'timeout'})
  const files=(await readdir(dir)).filter(n=>n.endsWith('.incident')).sort()
  assert.equal(files.length,20)
  assert.equal(JSON.parse(await readFile(join(dir,files[0]))).at,1711000000003)
  assert.equal(await readFile(join(dir,'policy.json'),'utf8'),'{}')
})
test('failed recovery waits, rechecks and holds at the configured cap',async()=>{
  for (const n of [0,4,1.5,'2']) assert.throws(()=>limits(2,1,n))
  const calls=[]
  const run=recovery(async(r,enabled)=>{assert.ok(await enabled());calls.push(r)})
  const rule={path:'demo',sha256:'file',attempts:2,cooldown:1}
  const step=(now,row={count:0},r=rule)=>run('app',r,row,now,()=>true)
  await step(0,{count:1,match:true})
  await step(10000)
  assert.equal(await step(20000),'launched')
  assert.equal(await step(30000),'retry')
  assert.equal(await step(79999),'retry')
  await step(80000,null)
  assert.equal(await step(90000),'retry')
  assert.equal(await step(100000),'launched')
  assert.equal(await step(110000),'held')
  assert.equal(await step(500000),'held')
  assert.equal(calls.length,2)
})
test('revoked approval, a failed safety check or a changed rule stops retries',async()=>{
  for (const action of ['revoke','fail','change']) {
    let count=0
    const step=recovery(async()=>{count++;if(action==='fail') throw Error()})
    const r={path:'demo',sha256:'file',attempts:3,cooldown:1}
    await step('app',r,{count:1,match:true},0)
    for (const time of [10,20,30]) await step('app',r,{count:0},time)
    const changed=action==='revoke'?null:action==='change'?{...r,attempts:2}:r
    for (const time of [90000,160000,240000]) await step('app',changed,{count:0},time)
    assert.equal(count,1)
  }
})
test('opted-in alerts cover pressure, retry, hold and recovery without local evidence',async()=>{
  const events=[]
  const alerts=programAlerts('A',{program:async e=>{events.push(e);return {telegram:'sent'}}})
  const row={name:'app.exe',count:1,vitals:{pressure:'cpu',clue:'secret',image:'secret'}}
  alerts.sample([row]);alerts.sample([row])
  for(const restart of ['retry','held','held']) alerts.sample([{...row,count:0,restart}])
  alerts.sample([{...row,vitals:{}}])
  await alerts.drain()
  assert.deepEqual(events.map(e=>e.change),['cpu','retry','held','recovered'])
  for(const e of events) {
    assert.ok(!JSON.stringify(e).includes('secret'))
    assert.ok(formatAlert(e).split(' · ').length>=5)
  }
})
