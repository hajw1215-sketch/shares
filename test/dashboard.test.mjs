import { adminHeaders } from '../tools/session-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { setTimeout as wait } from 'node:timers/promises'
import { monitor, observe, sandbox, serve } from '../developer/dashboard.mjs'
import { standalone } from '../tools/offline.mjs'

const headers = { 'X-ShareS':'dashboard' }
const state = async url => (await fetch(url+'/state',{headers})).json()
const submit = (url,op) => fetch(url+'/'+op,{method:'POST',headers:{...headers,origin:url}})
const read = async ({op}) => op==='status'
  ? { ok:true, active:'demo', digest:'a'.repeat(64), rendered:'Total 12.50' }
  : { ok:true, entries:[{ revision:'bad', message:'Quote check failed: PRIVATE TEXT' }] }

test('reads never run device tests or return arbitrary logs and rendered templates',async () => {
  const ops = []
  const d = await observe(r => { ops.push(r.op); return read(r) })
  assert.deepEqual(ops,['status','logs'])
  assert.equal(d.last.kind,'quote')
  assert.doesNotMatch(JSON.stringify(d), /PRIVATE/)
  const template = await observe(({op}) => op === 'status'
    ? {ok:true,active:'sample',rendered:'SECRET'} : {ok:true,entries:[]})
  assert.equal(template.price,null)
  assert.equal((await observe(()=>({ok:false}))).state,'unavailable')
  await assert.rejects(observe(()=>({ok:true,active:'<invalid>'})))
})

test('offline and stale samples hide live fields and reconnect independently',async () => {
  let ok = true
  const d = monitor({id:'01',exchange:r=>ok ? read(r) : Promise.reject(Error('disconnected'))})
  await d.poll()
  const first = d.get()
  assert.equal(first.price,'12.50')
  assert.equal(d.get(first.lastSeen+11000).state,'offline')
  ok = false
  await d.poll()
  assert.deepEqual(d.get(),{id:'01',state:'offline',lastSeen:first.lastSeen})
  ok = true
  await d.poll()
  assert.equal(d.get().state,'online')
})

test('one slow peer cannot stall other devices, and paired routes are read only',async t => {
  const sources = [{id:'1',exchange:()=>new Promise(()=>{})},{id:'2',exchange:read}]
  const app = await serve(sources)
  t.after(()=>app.close())
  Object.assign(headers,await adminHeaders(app))
  const { url } = app
  assert.match(url,/^http:\/\/127\.0\.0\.1:/)
  const page = await (await fetch(url)).text()
  assert.match(page,/data-mode="paired"/)
  assert.doesNotMatch(page,/modules\.js/)
  assert.equal((await fetch(url+'/state')).status,403)
  assert.equal((await fetch(url+'/state',{headers:{...headers,origin:'https://example.org'}})).status,403)
  assert.equal((await submit(url,'repair')).status,404)
  assert.equal((await submit(url,'replay')).status,404)
  assert.equal((await fetch(url+'/developer.env',{headers})).status,404)
  const rows = await state(url)
  assert.deepEqual(rows.map(r=>r.state),['waiting','online'])
  await assert.rejects(serve([sources[0],sources[0]]))
})

test('the local dashboard exercises the actual signed field agent and sees the build change',async t => {
  const app = await serve([await sandbox()])
  t.after(()=>app.close())
  Object.assign(headers,await adminHeaders(app))
  const { url } = app
  let [d] = await state(url)
  for (let i=0; i<50 && d.state==='waiting'; i++) {
    await wait(30)
    ;[d] = await state(url)
  }
  assert.equal(d.active,'baseline')
  assert.equal(d.last.kind,'quote')
  assert.equal(d.price,'12.50')
  assert.equal((await fetch(url+'/repair',{method:'POST',headers})).status,403)
  assert.equal((await submit(url,'repair')).status,204)
  const [after] = await state(url)
  assert.equal(after.active,'repaired')
  assert.notEqual(after.digest,d.digest)
  assert.equal(after.price,d.price)
  assert.equal((await submit(url,'replay')).status,204)
  const [again] = await state(url)
  assert.equal(again.active,'baseline')
  assert.equal(again.failures,2)
})

test('offline dashboard runs the bundled modules and never needs a host',async () => {
  const page = await standalone()
  assert.match(page,/data-mode="demo"/)
  assert.doesNotMatch(page,/<script src=|<link rel="stylesheet"/)
  const js = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n')
  const fleet = runInNewContext(js.replace(/startConsole\(\)\s*$/, 'browserFleet(samples)'),{atob})
  const [first,second,third] = fleet.read()
  assert.equal(second.state,'unavailable')
  assert.equal(second.price,undefined)
  assert.throws(()=>fleet.act('02','resume','stale'))
  fleet.act('02','resume',second.recovery.id)
  assert.equal(fleet.read()[1].digest,second.recovery.digest)
  assert.equal(fleet.read()[1].price,'12.50')
  fleet.act('02','drill')
  assert.notEqual(fleet.read()[1].recovery.id,second.recovery.id)
  assert.equal(first.price,'12.50')
  assert.equal(first.last.revision,'broken')
  assert.equal(third.state,'offline')
  fleet.act('01','repair')
  const [fixed] = fleet.read()
  assert.notEqual(first.digest,fixed.digest)
  assert.equal(first.price,fixed.price)
  fleet.act('03','toggle')
  assert.equal(fleet.read()[2].state,'online')
  fleet.act('01','toggle')
  assert.equal(fleet.read()[0].digest,undefined)
})

test('a read-only monitor strips the recovery ticket, and lost replies never retry',async () => {
  let attempts = 0
  const recovery = { id:'aaaa0000-0000-0000-0000-000000000000', revision:'kiosk', digest:'a'.repeat(64) }
  const exchange = async ({op}) => {
    if (op==='resume') { attempts++; throw Error('reply lost') }
    return {ok:false,recovery}
  }
  const readOnly = monitor({id:'01',exchange})
  await readOnly.poll()
  assert.equal(readOnly.get().recovery,undefined)
  assert.equal(await readOnly.resume(recovery.id),false)
  const device = monitor({id:'01',allowRecovery:true,exchange})
  await device.poll()
  await assert.rejects(device.resume(recovery.id),/reply lost/)
  await device.poll()
  assert.equal(attempts,1)
})

test('an accepted recovery needs a matching fresh readback',async () => {
  const id = 'aaaa0000-0000-0000-0000-000000000000'
  let stopped = true
  const d = monitor({id:'01',allowRecovery:true,exchange:async req=>{
    if (req.op==='resume') {
      stopped = false
      return {ok:true,active:'demo',digest:'b'.repeat(64),rendered:'Total 12.50'}
    }
    return stopped ? {ok:false,recovery:{id,revision:'demo',digest:'b'.repeat(64)}} : read(req)
  }})
  await d.poll()
  await assert.rejects(d.resume(id),/mismatch/)
})

test('offline enrollment selects a fourth kiosk and verifies the sample module once',async()=>{
  const page = await standalone()
  const js = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n')
  const fleet = runInNewContext(js.replace(/startConsole\(\)\s*$/, 'browserFleet(samples)'),{atob})
  const data = {code:'DEMO-04',name:'Lobby',site:'West'}
  assert.throws(()=>fleet.enroll({...data,code:'unknown'}))
  assert.equal(fleet.enroll(data).id,'04')
  assert.throws(()=>fleet.enroll(data))
  const d = fleet.read()[3]
  const update = {id:d.id,from:d.active,previous:d.digest,digest:d.update.digest,target:d.update.revision}
  assert.throws(()=>fleet.deploy({...update,previous:'stale'}))
  fleet.deploy(update)
  const after = fleet.read()[3]
  assert.equal(after.price,'12.50')
  assert.equal(after.digest,d.update.digest)
  assert.equal(after.attempt.result,'verified')
  assert.throws(()=>fleet.deploy(update))
})
