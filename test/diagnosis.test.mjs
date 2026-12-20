import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { standalone } from '../tools/offline.mjs'
import { analyze } from '../developer/diagnose.mjs'
import { observe } from '../developer/dashboard.mjs'

const js = [...(await standalone()).matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n')
const { diagnose, browserFleet, samples } = runInNewContext(
  js.replace(/startConsole\(\)\s*$/, '({ diagnose, browserFleet, samples })'), {atob})

test('offline simulation supports delayed recovery, independent agents and a repeat-stop hold', () => {
  let now = 0
  const fleet = browserFleet(samples,()=>now)
  const read = () => fleet.read()[1]
  assert.equal(diagnose(fleet.read()[0]),'sign')
  assert.equal(diagnose(fleet.read()[2]),'link')
  const digest = read().recovery.digest
  fleet.act('02','auto')
  now = 2999
  assert.equal(read().policy.phase,'pending')
  assert.equal(diagnose(read()),'exercise')
  fleet.act('02','toggle')
  now = 3500
  assert.equal(read().policy,undefined)
  fleet.act('02','toggle')
  assert.equal(read().policy.phase,'verified')
  assert.equal(read().price,'12.50')
  assert.equal(read().digest,digest)
  assert.equal(diagnose(read()),'exercise')
  fleet.act('02','drill')
  assert.equal(diagnose(read()),'repeat')
  now += 70000
  assert.equal(read().policy.phase,'held')
  assert.equal(read().policy.attempts,1)
  fleet.act('02','resume',read().recovery.id)
  fleet.act('02','drill')
  assert.equal(read().policy.phase,'pending')
  fleet.act('02','auto')
  now += 5000
  assert.equal(read().state,'unavailable')
})

test('local inference distinguishes unseen pricing examples and abstains for unsupported evidence', () => {
  for (const [delta,label] of [[1.92,'sign'],[1.05,'missing'],[-1.03,'double'],[1.5,'pricing'],[3.9,'pricing'],[undefined,'pricing']]) {
    assert.equal(diagnose({state:'online',price:'12.50',last:{kind:'quote',delta}}),label)
  }
  for (const [reason,label] of [['timeout','slow'],['signal','worker'],['error','worker'],['exit','worker']]) {
    assert.equal(diagnose({state:'unavailable',policy:{phase:'pending',reason}}),label)
  }
  assert.equal(diagnose({state:'unavailable'}),'unknown')
  assert.equal(diagnose({state:'unavailable',policy:{phase:'failed',reason:'drill'}}),'verification')
  assert.equal(diagnose({state:'online'}),'none')
})

const sample = async ({op}) => op==='status'
  ? {ok:true,active:'secret-id',rendered:'Total 12.50',digest:'a'.repeat(64),
      policy:{phase:'verified',reason:'private',attempts:2,successes:1}}
  : {ok:true,entries:[{revision:'secret-id',message:'Quote check failed: qty=2 unitCents=987 discountCents=111 expected=1863 actual=2085'}]}

test('projection drops untrusted policy metadata and the model only receives bounded facts', async () => {
  const d = await observe(sample)
  assert.equal(d.policy,undefined)
  assert.equal(d.last.delta,2)
  assert.equal(diagnose(d),'sign')
  const calls = []
  const advisory = {hypothesis:'likely sign',evidence:'twice',uncertainty:'historical',nextCheck:'review',recoveryPlan:'stay on baseline',stopCondition:'unstable'}
  const out = await analyze(req=>{calls.push(req.op);return sample(req)},true,async prompt=>{
    assert.match(prompt,/Korean/)
    assert.doesNotMatch(prompt,/secret|987|private|aaaaaa|2085/)
    return advisory
  })
  assert.deepEqual(calls,['status','logs'])
  assert.deepEqual(out.advisory,advisory)
  await assert.rejects(analyze(sample,false,async()=>({...advisory,op:'resume'})),/Invalid report/)
  await assert.rejects(analyze(sample,false,async()=>({...advisory,nextCheck:'\u001b[1m'})),/Invalid report/)
  await assert.rejects(analyze(async()=>({ok:true,active:null,entries:[]}),false,()=>assert.fail()),/No incident/)
})
