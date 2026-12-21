import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {standalone} from '../tools/offline.mjs'
import {observePair} from '../tools/pilot.mjs'

const env={SHARES_PEER:'127.0.0.1',SHARES_DEVICE_FINGERPRINT:'f'.repeat(64)}
const stable={ok:true,active:'private-name',digest:'b'.repeat(64),rendered:'Total 12.50'}
const measure=(...rows)=>observePair(env,rows.length,async()=>{
  const row=rows.shift()
  if (!row) throw Error('Private failure')
  return row
},async()=>{})

test('read-only reports distinguish idle, unavailable, changed and healthy without identifying information',async()=>{
  const empty={ok:true,active:null}
  assert.equal((await measure(empty,empty)).result,'connected-empty')
  assert.equal((await measure(stable,stable)).result,'stable-quote')
  assert.equal((await measure(empty,stable)).result,'review')
  const report=await measure(stable,{...stable,active:'new'},null,{ok:false},{...stable,rendered:'Total 0.00'})
  assert.equal(report.versionChanges,1)
  assert.equal(report.unreachable,1)
  assert.equal(report.unhealthy,2)
  assert.equal(report.result,'review')
  assert.doesNotMatch(JSON.stringify(report),/private|127\.0|bbbbbb|ffffff|12\.50/i)
})
test('pilot rejects invalid, unpinned, non-private or excessive requests before connecting',async()=>{
  for (const [options,n] of [[env,0],[env,121],[{...env,SHARES_PEER:'example.org'},1],[{...env,SHARES_DEVICE_FINGERPRINT:''},1]]) {
    let calls=0
    await assert.rejects(observePair(options,n,async()=>{calls++},async()=>{}))
    assert.equal(calls,0)
  }
})

test('guided demo handles cancellation, confirmed restart and rollback with unchanged total',async()=>{
  const html=await standalone()
  const code=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n')
  let ms=5000
  const {fleet,guide}=runInNewContext(code.replace(/startConsole\(\)\s*$/,
    'const fleet=browserFleet(samples);({fleet,guide:guidedPilot(fleet)})'),{atob,Date:{now:()=>ms}})
  const view=()=>guide.view(fleet.read()[0])
  const original=fleet.read()[0].digest
  assert.equal(view(),'start')
  guide.act('start')
  assert.equal(view(),'pending')
  guide.act('pending')
  ms+=22000
  assert.equal(view(),'start')
  guide.act('start')
  ms+=20001
  assert.equal(view(),'restart')
  assert.notEqual(fleet.read()[0].digest,original)
  guide.act('restart')
  assert.equal(view(),'rollback')
  guide.act('rollback')
  assert.equal(view(),'done')
  const [d]=fleet.read()
  assert.equal(d.digest,original)
  assert.equal(d.price,'12.50')
  assert.equal(d.prior,null)
})
