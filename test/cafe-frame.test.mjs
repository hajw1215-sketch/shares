import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFile} from 'node:fs/promises'
import {setImmediate as flush} from 'node:timers/promises'
import {builds} from '../projects/cafe/pins.mjs'

test('each viewport uses a new sandbox and a late load cannot steal its port',async()=>{
  const source=await readFile(new URL('../docs/cafe.js',import.meta.url),'utf8')
  const mounted=[],sent=[],channels=[]
  let late
  const els={
    cafeFrame:{cloneNode(){
      return {style:{},remove(){this.removed=true},contentWindow:{postMessage:(mode,target,ports)=>sent.push(ports[0])}}
    }},
    cafeCanvas:{clientWidth:630,style:{},replaceChildren(frame){
      assert.ok(frame.srcdoc.includes('Content-Security-Policy'))
      mounted.push(frame)
      late?.()
      late=frame.onload
      frame.onload()
    }}
  }
  class Worker{
    postMessage(){this.onmessage({data:{bundle:['','',''],hashes:builds[0]}})}
    terminate(){}
  }
  class MessageChannel{
    constructor(){
      this.port1={close(){this.closed=true}}
      this.port2={}
      channels.push(this)
    }
  }
  const factory=runInNewContext(source+'\ncafePanel',{Worker,MessageChannel,addEventListener(){},setTimeout(){},clearTimeout(){}})
  const screens=[]
  function state(stage){
    return {granted:true,deviceApproval:true,job:{id:'test',stage,active:true,changed:1+screens.length,
      results:stage==='build'?[]:[{screens:screens.slice()}]}}
  }
  const panel=factory({$:id=>els[id]??={},show(){},t:en=>en,api:async(_,data)=>{
    if(data.decision==='source')return {files:[]}
    if(data.decision==='screen')screens.push(data.result)
    return {cafe:state('test')}
  }})
  assert.equal(panel.frameVersion,2)
  panel.update(state('build'))
  for(const [i,width] of [360,768,1080].entries()){
    await flush()
    assert.equal(mounted[i].width,String(width))
    assert.equal(sent.length,i+1)
    assert.equal(sent[i],channels[i].port2)
    if(i){
      assert.notEqual(mounted[i],mounted[i-1])
      assert.equal(mounted[i-1].removed,true)
      assert.equal(channels[i-1].port1.closed,true)
    }
    if(i<2)await channels[i].port1.onmessage({data:{result:{failed:[]}}})
  }
  panel.reset()
  late()
  assert.equal(sent.length,3)
  assert.ok(mounted.every(f=>f.removed))
  assert.ok(channels.every(c=>c.port1.closed))
})
