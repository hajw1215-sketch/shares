import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {runInNewContext} from 'node:vm'
import {checkoutBuild,sales,reference,runPrices,repair} from '../developer/checkout-build.mjs'

async function worker(data){
  const src=await readFile(new URL('../docs/checkout-worker.js',import.meta.url),'utf8')
  const self={}
  runInNewContext(src,{self,crypto,atob})
  return new Promise(resolve=>{
    self.postMessage=v=>resolve(v&&Array.from(v))
    self.onmessage({data})
  })
}
test('checkout regression, locally constrained model edit, repeat and baseline',async()=>{
  const first=await checkoutBuild('first')
  const actual=await worker({...first,stage:'first'})
  assert.deepEqual(actual,runPrices(first))
  assert.equal(actual[0],1750)
  let asked
  const result=await repair(first,actual,{list:[{id:'llama'}],prepare({input}){
    asked=input
    return async()=>({text:'{"op":"sub","floor":true}'})
  }},new AbortController().signal)
  assert.match(asked,/1750/)
  assert.equal(result.method,'local-model')
  assert.equal(result.checks,72)
  const expected=sales.map(reference)
  assert.deepEqual(await worker({...result.artifact,stage:'retry'}),expected)
  assert.deepEqual(await worker({...await checkoutBuild('baseline'),stage:'baseline'}),expected)
  assert.equal(await worker({...first,stage:'retry'}),null)
  assert.equal(await worker({...first,bytes:'AA==',stage:'first'}),null)
})
test('invalid model output stays data and only bounded arithmetic edits are tried',async()=>{
  const first=await checkoutBuild('first')
  const result=await repair(first,runPrices(first),{list:[{id:'ollama'}],
    prepare:()=>async()=>({text:'{"op":"other","floor":false}'})},new AbortController().signal)
  assert.equal(result.method,'bounded-search')
  assert.deepEqual(runPrices(result.artifact),sales.map(reference))
})
