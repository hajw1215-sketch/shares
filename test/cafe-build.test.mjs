import test from 'node:test'
import assert from 'node:assert/strict'
import {readSources,build,editSources} from '../projects/cafe/build.mjs'
import {builds} from '../projects/cafe/pins.mjs'
import {shop} from '../projects/cafe/orders.mjs'

test('café reproducible browser artifacts and two constrained edits',async()=>{
  const files=await readSources()
  assert.deepEqual(await build(files),builds[0])
  assert.deepEqual(await build(editSources(files,{amount:'quantity',layout:'fluid'})),builds[1])
  assert.throws(()=>editSources(files,{amount:'other',layout:'fluid'}))
})
test('café service recalculates totals, blocks sold out lines and deduplicates orders',()=>{
  const {call}=shop()
  const req={op:'place',key:'order-1',cart:{latte:2,bread:1},coupon:true,total:11000}
  assert.equal(call({op:'menu'}).menu.length,3)
  assert.throws(()=>call({...req,cart:{tea:1}}))
  assert.throws(()=>call({...req,cart:{latte:15}}))
  assert.equal(call({...req,total:6500}).error,'price')
  const receipt=call(req)
  assert.equal(receipt.total,11000)
  assert.deepEqual(call(req),receipt)
  assert.equal(call({...req,cart:{bread:1},total:2000}).error,'conflict')
  assert.deepEqual(call({op:'receipt',key:req.key}),receipt)
  assert.equal(call(req,'tablet').number,2)
  assert.equal(call(req,'tablet').number,2)
  assert.equal(shop().call({op:'receipt',key:req.key}).error,'missing')
})
