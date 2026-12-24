import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {resolve} from 'node:path'
import {providers,drawing} from '../developer/providers.mjs'
import {quickLink} from '../developer/quick.mjs'
import {desk} from '../developer/desk.mjs'
import {setImmediate as tick} from 'node:timers/promises'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const brief={mode:'chat',provider:'llama',input:'private notes',lang:'en'}
const signal=new AbortController().signal
const env={SHARES_AI_MODEL:'qwen',SHARES_OLLAMA_MODEL:'test',SHARES_OPENAI_MODEL:'chat',SHARES_OPENAI_KEY:'host-private-key'}
test('fixed providers, chat context, separate cloud consent and private credential',async()=>{
 const requests=[]
 const p=providers(env,async(url,init)=>{
   requests.push({url,...init})
   const message={content:'reply'}
   return Response.json({message,choices:[{message}]})
 })
 assert.ok(!JSON.stringify(p.list).includes(env.SHARES_OPENAI_KEY))
 const cloud={...brief,provider:'openai'}
 assert.throws(()=>p.prepare(cloud,true))
 assert.throws(()=>p.prepare({...cloud,consent:true},false))
 assert.throws(()=>p.prepare({...brief,provider:'https://other.example'}))
 assert.throws(()=>p.prepare({...brief,history:['one']}))
 assert.throws(()=>p.prepare({...brief,input:'a'.repeat(4001)}))
 await p.prepare({...cloud,consent:true},true)(signal)
 assert.equal(requests[0].headers.Authorization,'Bearer host-private-key')
 assert.equal(requests[0].url,'https://api.openai.com/v1/chat/completions')
 await p.prepare({...brief,provider:'ollama',history:['question','answer']})(signal)
 assert.equal(requests[1].url,'http://127.0.0.1:11434/api/chat')
 assert.equal(JSON.parse(requests[1].body).messages[2].role,'assistant')
 for(const mode of ['summary','draft','rewrite','translate']){
   assert.equal((await p.prepare({...brief,mode})(signal)).text,'reply')
   assert.equal(requests.at(-1).headers.Authorization,undefined)
   assert.equal(requests.at(-1).redirect,'error')
 }
})
test('image providers return data only and reject model markup, external URLs and oversized responses',async()=>{
 const shapes=drawing('<script>bad()</script><rect width="10" fill="url(other)"/><circle r="80" onclick="bad"/>')
 assert.deepEqual(shapes,[{type:'rect',a:{width:10}},{type:'circle',a:{r:80}}])
 assert.throws(()=>drawing('<image href="secret"/>'))
 const image=providers({SHARES_IMAGE_MODEL:'example'},async(url,opts)=>{
   assert.equal(url,'http://127.0.0.1:7860/v1/images/generations')
   assert.equal(opts.redirect,'error')
   return Response.json({data:[{url:'https://example.com/photo'}]})
 })
 const data={...brief,provider:'diffusion',mode:'image'}
 assert.throws(()=>image.prepare({...data,input:'<custom>'}))
 await assert.rejects(image.prepare(data)(signal))
 const p=providers(env,async()=>new Response('A'.repeat(65537)))
 await assert.rejects(p.prepare(brief)(signal))
})
async function setup(t){
 const dir=await mkdtemp(join(tmpdir(),'shares-tasks-'))
 const records=[],started=[],release=[]
 let clock=0
 const engine=providers(env,async(url,{signal})=>{
   started.push(signal)
   return new Promise((ok,no)=>{
     signal.addEventListener('abort',()=>no(Error('stopped')))
     release.push(()=>ok(Response.json({choices:[{message:{content:'result'}}]})))
   })
 })
 const hub=await desk({dir,env,engine,identity:()=> 'a'.repeat(64),now:()=>clock,
   audit:{record:async(...args)=>records.push(args)}})
 t.after(async()=>{hub.close();await rm(dir,{recursive:true,force:true})})
 const admin=(action,data={},name='owner')=>hub.controller({action,...data},{name,mfa:true,role:'admin'},async()=>true)
 async function connect(label,owner){
   const {pin,ticket}=await hub.guest({action:'new'})
   const g=(action,data={})=>hub.guest({action,...data},ticket)
   const {id}=await admin('link',{pin,label,save:true,ai:true},owner)
   await g('accept',{ai:true,save:true})
   return {g,id,status:async()=>(await g('status')).work}
 }
 return {admin,connect,started,release,records,next:()=>clock+=2000}
}
test('two browsers share a FIFO worker, opt in to copies and cannot read other results',async t=>{
 const {connect,admin,release,records,started}=await setup(t)
 const a=await connect('Laptop'),b=await connect('Tablet'),c=await connect('Office','someone')
 const {id}=await a.g('submit',brief)
 await b.g('submit',brief)
 await tick()
 assert.equal(started.length,1)
 assert.equal((await b.status()).jobs[0].position,2)
 assert.equal((await admin('list',{},'someone')).jobs.length,0)
 assert.deepEqual((await a.status()).peers,[])
 release.shift()();await tick()
 assert.equal(started.length,2)
 await assert.rejects(b.g('result',{id}))
 await assert.rejects(b.g('delete',{id}))
 assert.equal((await a.g('result',{id})).text,'result')
 await b.g('receive',{enable:true})
 assert.deepEqual((await c.status()).peers,[])
 const peer=(await a.status()).peers[0].id
 await a.g('send',{id,peer})
 await assert.rejects(a.g('send',{id,peer}))
 const copy=(await b.status()).jobs.find(x=>x.from)
 assert.equal(copy.from,'Laptop')
 assert.equal((await b.g('result',{id:copy.id})).text,'result')
 assert.ok(!JSON.stringify([records,await admin('list')]).includes(brief.input))
})
test('revocation aborts the running job, drops waiting tasks and clears results',async t=>{
 const {admin,connect,started,next}=await setup(t)
 const a=await connect('Laptop')
 const {id}=await a.g('submit',brief)
 await assert.rejects(a.g('submit',brief))
 next();await a.g('submit',brief)
 next();await assert.rejects(a.g('submit',brief))
 await tick()
 await admin('permissions',{id:a.id,operators:false,ai:false})
 assert.equal(started[0].aborted,true)
 assert.equal(await a.status(),undefined)
 await assert.rejects(a.g('result',{id}))
 assert.equal((await admin('list')).jobs.length,0)
})
test('only owner can cancel a task from host, guest can cancel a waiting task',async t=>{
 const {admin,connect,started,next}=await setup(t)
 const a=await connect('Laptop')
 const first=await a.g('submit',brief)
 next();const nextJob=await a.g('submit',brief)
 await tick()
 await a.g('cancel',nextJob)
 await assert.rejects(admin('cancelJob',first,'other'))
 await admin('cancelJob',first)
 assert.equal(started[0].aborted,true)
 assert.ok((await a.status()).jobs.every(j=>j.state==='cancelled'))
})
test('connector accepts only the expected HTTPS suffix and locks the listener on exit',async()=>{
 const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stderr:new PassThrough(),kill(){}})
 let locked=false
 const p=quickLink(resolve('cloudflared.exe'),12345,()=>locked=true,(exe,args)=>{
   assert.equal(args.at(-1),'http://127.0.0.1:12345')
   return child
 })
 child.stdout.write('https://unrelated.trycloudflare.com.example.org ')
 child.stderr.write('https://sample.trycloud')
 child.stderr.write('flare.com |')
 const link=await p
 assert.equal(link.url,'https://sample.trycloudflare.com')
 child.emit('exit')
 assert.ok(locked)
})

test('short links reject saved credentials, registration and screen access',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'shares-quick-'))
 const hub=await desk({dir,env:{quickConnector:()=>{},SHARES_AI_MODEL:'local'},identity:()=> 'a'.repeat(64),
   audit:{record:async()=>{}}})
 t.after(async()=>{hub.close();await rm(dir,{recursive:true,force:true})})
 const admin=data=>hub.controller(data,{name:'sample',role:'admin',mfa:true},async()=>true)
 const {ticket,pin}=await hub.guest({action:'new'})
 const data={action:'link',pin,label:'test',ai:true}
 await assert.rejects(admin({...data,save:true}))
 const {id}=await admin(data)
 await hub.guest({action:'accept',save:false,ai:true},ticket)
 assert.equal((await hub.guest({action:'status'},ticket)).quick,true)
 await assert.rejects(admin({action:'request',id}))
 await assert.rejects(hub.guest({action:'resume'},'a'.repeat(64)))
})

test('owner may send a local task only to an explicitly listening tab, with a per-tab receipt',async t=>{
 const {admin,connect,records,release,next}=await setup(t)
 const a=await connect('Lobby'),b=await connect('Kitchen')
 const send={id:a.id,mode:'draft',input:'private sample',lang:'ko'}
 await assert.rejects(admin('dispatch',send))
 await a.g('display',{enable:true})
 const {grant}=(await admin('list')).devices.find(d=>d.id===a.id)
 assert.ok(grant)
 assert.equal((await admin('list',{},'other')).devices.find(d=>d.id===a.id).grant,undefined)
 await assert.rejects(admin('dispatch',{...send,grant},'other'))
 await assert.rejects(admin('dispatch',{...send,grant,id:b.id}))
 await assert.rejects(admin('dispatch',{...send,grant,mode:'unknown'}))
 const job=await admin('dispatch',{...send,grant,provider:'openai'})
 await tick()
 const row=(await a.status()).jobs[0]
 assert.equal(row.provider,'llama')
 assert.ok(row.host)
 await assert.rejects(a.g('shown',job))
 release.shift()();await tick()
 await assert.rejects(b.g('shown',job))
 await assert.rejects(b.g('result',job))
 assert.equal((await a.g('result',job)).text,'result')
 await a.g('shown',job)
 assert.equal((await admin('list')).jobs[0].shown,true)
 assert.ok(!JSON.stringify(records).includes(send.input))
 await a.g('display',{enable:false})
 await assert.rejects(a.g('result',job))
 await a.g('display',{enable:true})
 next()
 await assert.rejects(admin('dispatch',{...send,grant}))
})
test('stopping host display aborts the poster task but preserves guest jobs',async t=>{
 const {admin,connect,started,release,next}=await setup(t)
 const a=await connect('Cafe')
 await a.g('display',{enable:true})
 const {grant}=(await admin('list')).devices[0]
 const job=await admin('dispatch',{id:a.id,grant,mode:'poster'})
 await tick()
 next()
 const self=await a.g('submit',brief)
 await a.g('display',{enable:false})
 assert.equal(started[0].aborted,true)
 await tick()
 assert.equal(started.length,2)
 release.at(-1)();await tick()
 await assert.rejects(a.g('result',job))
 assert.equal((await a.g('result',self)).text,'result')
})
test('host poster is render data and becomes available only after all three model decisions',async t=>{
 const {admin,connect,release}=await setup(t)
 const a=await connect('Cafe')
 await a.g('display',{enable:true})
 const {grant}=(await admin('list')).devices[0]
 const job=await admin('dispatch',{id:a.id,grant,mode:'poster'})
 for(let i=0;i<3;i++){
   await tick();await assert.rejects(a.g('result',job))
   assert.equal((await a.status()).jobs[0].preview.step,i+1)
   assert.equal((await admin('list')).jobs[0].preview,undefined)
   release.shift()()
 }
 await tick()
 const {poster}=await a.g('result',job)
 assert.equal(poster.step,4)
 assert.equal(poster.line,'result')
 assert.equal(poster.brand,'달빛커피')
})
