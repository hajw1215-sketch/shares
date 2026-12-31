import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'
import {callFit} from '../tools/kiosk/fit-mcp.mjs'
import {frameLoop} from '../tools/kiosk/loop.mjs'
import {inspect,pickPolicy} from '../tools/kiosk/boarding.mjs'
import {writeMailbox} from '../developer/report-agent.mjs'

const first={target:1600,buffer:1024,edge:false}
const control={target:1024,buffer:1024,edge:true}
const engine={list:[{id:'llama'}],prepare:()=>async()=>({text:'{"mode":"fit"}'})}
const temp=async t=>{
 const dir=await mkdtemp(join(tmpdir(),'fit-'))
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}))
 return dir
}
test('reject impossible pixels and out-of-range data; rule cannot be credited to a model',async()=>{
 for(const sample of [{...first,edge:true},{...first,target:99999},{...control,extra:'payload'},{...first,target:1600.2}])
  assert.throws(()=>inspect(sample,'fixed'))
 assert.equal(inspect(control,'fixed').passed,true)
 assert.equal(inspect({...first,target:1025},'fixed').edge,false)
 const signal=AbortSignal.timeout(10000)
 assert.equal((await pickPolicy(engine,first,signal)).method,'local-model')
 for(const model of [null,{...engine,prepare:()=>async()=>({text:'{"mode":"fixed"}'})}])
   assert.equal((await pickPolicy(model,first,signal)).method,'rule')
})
test('MCP rejects stale, unapproved and arbitrary input, and never overwrites an active command',async t=>{
 const root=await temp(t),path=join(root,'state.json'),nonce=randomUUID()
 for(const extra of [{updated:Date.now()-60000},{available:false},{boarding:false},{active:true}]){
   await writeMailbox(path,{nonce,updated:Date.now(),boarding:true,available:true,active:false,...extra})
   await assert.rejects(callFit(root,'shares_fit_run'))
 }
 await writeMailbox(path,{nonce,updated:Date.now(),boarding:true,available:true,active:false})
 for(const args of [null,[],{code:'x'},{url:'x'},{path:'x'}])await assert.rejects(callFit(root,'shares_fit_run',args))
 assert.equal((await callFit(root,'shares_fit_run')).state,'submitted')
 await assert.rejects(callFit(root,'shares_fit_run'))
})
test('frame mailbox pins the approved session, matches size, handles no failure, cancel and revoke',async t=>{
 const dir=await temp(t),root=join(dir,'frame'),r={frame25:true,boarding:true}
 let enabled=true
 const hub=await frameLoop({dir,device:{label:'fixture'},eligible:()=>({connected:r}),allowed:()=>enabled,engine})
 t.after(()=>hub.close())
 const tool=(name,args)=>callFit(root,'shares_fit_'+name,args)
 async function until(fn){
   for(let i=0;i<120;i++){const s=await tool('status');if(fn(s))return s;await sleep(50)}
   assert.fail('state timeout')
 }
 await until(s=>s.available)
 async function start(){
   const {id}=await tool('run')
   await until(s=>s.id===id&&s.stage==='first')
   return id
 }
 const send=(id,stage,sample)=>hub.handle(r,{op:'boarding',id,stage,sample,control})
 for(const target of [1600,1536]){
   const id=await start()
   assert.equal(hub.view({...r}),undefined)
   await assert.rejects(hub.handle({...r},{id,op:'boarding',stage:'first',sample:first,control}))
   await send(id,'first',first)
   await until(s=>s.stage==='retry')
   await send(id,'retry',{target,buffer:target,edge:true})
   assert.equal((await tool('status')).stage,target===1600?'verified':'resized')
 }
 await send(await start(),'first',control)
 assert.equal((await tool('status')).stage,'no-failure')
 const id=await start()
 await assert.rejects(tool('cancel',{id:randomUUID()}))
 await tool('cancel',{id})
 await until(s=>s.stage==='cancelled')
 await start()
 enabled=false
 await hub.revoke()
 assert.equal((await tool('status')).stage,'revoked')
 assert.equal(hub.view(r),undefined)
})

test('stdio negotiates tools and refuses to run offline or accept content',async t=>{
 const home=await temp(t)
 const {spawnSync}=await import('node:child_process')
 const {fileURLToPath}=await import('node:url')
 const messages=[
   ['tools/list'], ['initialize',{protocolVersion:'2025-06-18'}], ['tools/list'],
   ['tools/call',{name:'shares_fit_status',arguments:{}}],
   ['tools/call',{name:'shares_fit_run',arguments:{}}],
   ['tools/call',{name:'shares_fit_run',arguments:{html:'x'}}],
   ['tools/call',{name:'other'}]
 ].map(([method,params],id)=>JSON.stringify({jsonrpc:'2.0',id,method,params}))
 const cli=fileURLToPath(new URL('../tools/kiosk/fit-mcp.mjs',import.meta.url))
 const p=spawnSync(process.execPath,[cli],{env:{...process.env,USERPROFILE:home,HOME:home},
    encoding:'utf8',timeout:15000,input:messages.join('\n')+'\n'})
 assert.equal(p.status,0,p.stderr)
 const replies=p.stdout.trim().split('\n').map(s=>JSON.parse(s))
 assert.equal(replies[0].error.code,-32600)
 assert.equal(replies[1].result.protocolVersion,'2025-06-18')
 assert.deepEqual(replies[2].result.tools.map(x=>x.name),['shares_fit_status','shares_fit_run','shares_fit_cancel'])
 assert.equal(JSON.parse(replies[3].result.content[0].text).available,false)
 assert.ok(replies[4].result.isError&&replies[5].result.isError)
 assert.equal(replies[6].error.code,-32602)
})
