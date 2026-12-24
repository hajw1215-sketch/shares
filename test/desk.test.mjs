import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {TOTP} from 'otpauth'
import {desk,portal} from '../developer/desk.mjs'
import {studio} from '../developer/studio.mjs'
import {startCenter} from '../developer/center.mjs'

async function temp(t){
 const root=join(tmpdir(),'shares-room-')
 const dir=await mkdtemp(root)
 t.after(async()=>{if(dir.startsWith(root))await rm(dir,{recursive:true,force:true})})
 return dir
}
test('two-factor setup, replay defense, recovery, and guest isolation',async t=>{
 const dir=await temp(t)
 let app=await startCenter(dir,{},[],0)
 t.after(()=>app.close())
 const api=(path,input,token,origin=app.url,base=app.url)=>fetch(base+path,{method:'POST',
   headers:{origin,'Content-Type':'application/json','X-ShareS':'dashboard',Authorization:'Bearer '+token},
   body:JSON.stringify(input)})
 const password=randomUUID(),name='manager'
 const login=async otp=>api('/login',{name,password,code:app.setup,otp})
 const {token}=await (await login()).json()
 const list=token=>api('/desk',{action:'list'},token)
 assert.equal((await list(token)).status,403)
 assert.equal((await api('/factor',{action:'begin',password:'incorrect'},token)).status,403)
 const {seed}=await (await api('/factor',{action:'begin',password},token)).json()
 const totp=new TOTP({secret:seed})
 const otp=totp.generate()
 const {backup}=await (await api('/factor',{action:'confirm',otp},token)).json()
 assert.equal(backup.length,32)
 const {portal}=await (await list(token)).json()
 assert.equal((await api('/login',{},null,portal,portal)).status,403)
 assert.equal((await api('/join',{action:'new'},null,'https://example.com',portal)).status,403)
 assert.equal((await fetch(portal+'/join.js')).status,200)
 assert.equal((await api('/join',{action:'new'},null,portal,portal)).status,200)
 assert.equal((await login()).status,401)
 assert.equal((await login(otp)).status,401)
 await app.close()
 app=await startCenter(dir,{},[],0)
 assert.equal((await login(otp)).status,401)
 const next=totp.generate({timestamp:Date.now()+30000})
 assert.equal((await login(next)).status,200)
 const recovered=await (await login(backup)).json()
 assert.equal(recovered.mfa,false)
 assert.equal((await list(recovered.token)).status,403)
 assert.ok(!(await readFile(join(dir,'audit.json'),'utf8')).includes(seed))
})
const admin={role:'admin',name:'host',mfa:true,token:'first'}
const operator={role:'operator',name:'ops',mfa:true,token:'second'}
async function setup(t,save=true,automatic=false,env={}) {
 const dir=await temp(t),logs=[]
 let clock=100000,active=true
 const make=()=>desk({dir,env,audit:{record:async(...e)=>logs.push(e)},identity:()=> '1'.repeat(64),
   now:()=>clock,ai:{model:'test',write:async()=>({text:'ad'})}})
 let hub=await make()
 t.after(()=>hub.close())
 const manage=(action,extra={},who=admin)=>hub.controller({action,...extra},who,async()=>active)
 const {pin,ticket}=await hub.guest({action:'new'})
 const field=(action,extra={})=>hub.guest({action,...extra},ticket)
 const data={pin,label:'Sample',ai:true,save}
 await assert.rejects(manage('link',data,operator))
 await assert.rejects(manage('link',data,{...admin,mfa:false}))
 const {id}=await manage('link',data)
 await assert.rejects(manage('link',data))
 const {credential}=await field('accept',{ai:true,save,automatic})
 assert.ok(!JSON.stringify(logs).includes(ticket))
 return {id,credential,field,manage,dir,ticket,hub,guest:(...a)=>hub.guest(...a),
   advance:n=>clock+=n,logout:()=>active=false,restart:async()=>{hub.close();hub=await make()}}
}
test('single-use links cannot arm, do not survive logout and expire in ten minutes',async t=>{
 for(const logout of [true,false]){
   const f=await setup(t,false)
   assert.equal(f.credential,undefined)
   await assert.rejects(f.field('arm'))
   if(logout)f.logout()
   else for(let i=0;i<60;i++){await f.field('status');f.advance(10000)}
   await assert.rejects(f.field('status'))
 }
})
test('registered AI survives restart, can be revoked and removed, never stores a raw credential',async t=>{
 const f=await setup(t)
 assert.ok(!(await readFile(join(f.dir,'browsers.json'),'utf8')).includes(f.credential))
 await f.restart()
 const {ticket}=await f.guest({action:'resume'},f.credential)
 assert.equal((await f.guest({action:'ad'},ticket)).text,'ad')
 await f.manage('permissions',{id:f.id,ai:false,operators:false})
 f.advance(11000)
 await assert.rejects(f.guest({action:'ad'},ticket))
 await f.manage('remove',{id:f.id})
 await assert.rejects(f.guest({action:'resume'},f.credential))
})
test('only named owner may reconnect without a prompt and viewers cannot use the desk',async t=>{
 const f=await setup(t)
 const id=f.id
 await f.field('arm')
 await assert.rejects(f.manage('list',{}, {...admin,role:'viewer'}))
 await assert.rejects(f.manage('request',{id},operator))
 await f.manage('permissions',{id,operators:true,ai:false})
 const c=await f.manage('request',{id},operator)
 assert.equal((await f.field('status')).call.auto,false)
 await assert.rejects(f.field('approve',{session:c.session,auto:true}))
 await f.manage('permissions',{id,operators:false,ai:false})
 assert.ok(!(await f.field('status')).call)
 const {session}=await f.manage('request',{id})
 assert.equal((await f.field('status')).call.auto,true)
 await f.field('approve',{session,auto:true})
 await assert.rejects(f.manage('offer',{id,session,offer:'m=audio 9'}))
 await f.field('disarm')
 await assert.rejects(f.manage('poll',{id,session}))
})
test('local AI destination is fixed, bounded, never follows redirects or returns raw server errors',async()=>{
 assert.equal(studio({}),null)
 const writer=studio({SHARES_AI_MODEL:'local'},async(url,init)=>{
   assert.equal(url,'http://127.0.0.1:8080/v1/chat/completions')
   assert.equal(init.redirect,'error')
   return new Response('UNSAFE_REPLY',{status:500})
 })
 await assert.rejects(writer.write({product:'test',offer:'deal',lang:'en'},new AbortController().signal),/^Error: Local AI unavailable$/)
})

test('active owner view is bounded by consent and cannot outlive pre-authorization',async t=>{
 const f=await setup(t)
 const {id}=f
 await f.field('arm')
 for(let i=0;i<359;i++){
   f.advance(10000)
   await f.field('status')
 }
 const {session}=await f.manage('request',{id})
 const sdp=mode=>['v=0','m=video 9 UDP/TLS/RTP/SAVPF 96','a='+mode,
   'a=fingerprint:sha-256 '+Array(32).fill('AB').join(':'),
   'a=candidate:1 1 udp 2130706431 private.local 32001 typ host',''].join('\r\n')
 const offer=sdp('recvonly')
 await assert.rejects(f.manage('offer',{id,session,offer}))
 await f.field('approve',{session,auto:true})
 await f.manage('offer',{id,session,offer})
 assert.equal((await f.field('status')).call.offer,offer)
 await assert.rejects(f.field('answer',{session,answer:offer}))
 await f.field('answer',{session,answer:sdp('sendonly')})
 assert.equal((await f.manage('poll',{id,session})).answer,sdp('sendonly'))
 f.advance(10000)
 assert.equal((await f.field('status')).armed,0)
 await assert.rejects(f.manage('poll',{id,session}))
})
test('a pending field invitation cannot be accepted after its confirmation window',async t=>{
 const dir=await temp(t)
 let clock=0
 const s=await desk({dir,identity:()=>'2'.repeat(64),now:()=>clock,audit:{record:async()=>{}}})
 t.after(s.close)
 const {pin,ticket}=await s.guest({action:'new'})
 await s.controller({action:'link',pin,label:'Temporary'},admin,async()=>true)
 for(let i=0;i<8;i++){clock+=10000;await s.guest({action:'status'},ticket)}
 clock+=10000
 await assert.rejects(s.guest({action:'accept',ai:false,save:false},ticket))
})

test('remembered auto-connect renews only the browser, never screen or display grants',async t=>{
 const f=await setup(t,true,true)
 const resume=()=>f.guest({action:'resume',automatic:true},f.credential)
 const device=async()=> (await f.manage('list')).devices[0]
 assert.equal((await device()).auto,true)
 await f.field('arm')
 await f.field('display',{enable:true})
 assert.ok((await device()).grant)
 assert.equal((await resume()).state,'busy')
 f.advance(23000)
 const first=await resume()
 assert.ok(first.ticket)
 assert.equal((await device()).grant,undefined)
 assert.equal((await device()).armed,false)
 await assert.rejects(f.field('status'))
 await f.restart()
 const second=await resume()
 assert.notEqual(second.ticket,first.ticket)
 await assert.rejects(f.guest({action:'status'},first.ticket))
 assert.equal((await f.guest({action:'status'},second.ticket)).device.auto,true)
 await f.manage('remove',{id:f.id})
 await assert.rejects(resume())
})
test('owner pause persists across restarts, operators and other owners cannot resume',async t=>{
 const f=await setup(t,true,true)
 const args={id:f.id}
 const resume=()=>f.guest({action:'resume',automatic:true},f.credential)
 await assert.rejects(f.manage('revoke',args,operator))
 await f.manage('revoke',args)
 await assert.rejects(f.field('status'))
 await f.restart()
 assert.equal((await resume()).state,'paused')
 assert.equal((await f.guest({action:'resume'},f.credential)).state,'paused')
 assert.equal((await f.manage('list')).devices[0].paused,true)
 for(const who of [operator,{...admin,name:'else'},{...admin,mfa:false}]){
   await assert.rejects(f.manage('reconnect',args,who))
 }
 await f.manage('reconnect',args)
 assert.ok((await resume()).ticket)
})
test('auto-connect is optional, can be withdrawn, and never upgrades a temporary link',async t=>{
 const once=await setup(t,false,true)
 await assert.rejects(once.field('automatic',{enable:true}))
 assert.equal((await once.manage('list')).devices[0].auto,false)
 const f=await setup(t)
 const resume=()=>f.guest({action:'resume',automatic:true},f.credential)
 await f.restart()
 assert.equal((await resume()).state,'manual')
 const {ticket}=await f.guest({action:'resume'},f.credential)
 await f.guest({action:'automatic',enable:true},ticket)
 await f.restart()
 const next=await resume()
 assert.ok(next.ticket)
 await f.guest({action:'automatic',enable:false},next.ticket)
 await f.restart()
 assert.equal((await resume()).state,'manual')
 assert.equal((await f.manage('list')).devices[0].auto,false)
})

test('a registered status stream delivers changes, closes on pause and signals resume without sharing a screen',async t=>{
 const f=await setup(t,true,true)
 const listener=await portal(f.hub)
 t.after(()=>listener.close())
 const watch=(ticket,waiting=false)=>fetch(listener.url+'/join',{method:'POST',headers:{
   origin:listener.url,Authorization:'Bearer '+ticket,'Content-Type':'application/json'
 },body:JSON.stringify({action:'watch',waiting}),signal:AbortSignal.timeout(15000)})
 const read=async reader=>JSON.parse(new TextDecoder().decode((await reader.read()).value))
 const res=await watch(f.ticket)
 assert.equal(res.status,200)
 assert.match(res.headers.get('content-type'),/ndjson/)
 const reader=res.body.getReader()
 assert.equal((await read(reader)).device.auto,true)
 assert.equal((await watch(f.ticket)).status,409)
 await f.field('display',{enable:true})
 assert.equal((await read(reader)).work.display,true)
 await f.manage('revoke',{id:f.id})
 assert.equal((await reader.read()).done,true)
 const wait=(await watch(f.credential,true)).body.getReader()
 assert.deepEqual(await read(wait),{state:'paused'})
 await f.manage('reconnect',{id:f.id})
 assert.deepEqual(await read(wait),{state:'ready'})
 assert.equal((await wait.read()).done,true)
 assert.equal((await f.manage('list')).devices[0].online,false)
 const fresh=await f.guest({action:'resume',automatic:true},f.credential)
 const status=await f.guest({action:'status'},fresh.ticket)
 assert.equal(status.armed,0)
 assert.equal(status.work.display,false)
})
test('a one-time visitor cannot hold open a registered status stream',async t=>{
 const f=await setup(t,false)
 const listener=await portal(f.hub)
 t.after(()=>listener.close())
 const res=await fetch(listener.url+'/join',{method:'POST',headers:{
   origin:listener.url,Authorization:'Bearer '+f.ticket,'Content-Type':'application/json'
 },body:JSON.stringify({action:'watch'})})
 assert.equal(res.status,409)
})

test('AI-only guest mode allows saved connections and denies both viewing and preapproval',async t=>{
 const f=await setup(t,true,true,{SHARES_GUEST_AI_ONLY:'1'})
 assert.equal((await f.manage('list')).aiOnly,true)
 assert.equal((await f.field('status')).aiOnly,true)
 await assert.rejects(f.manage('request',{id:f.id}))
 await assert.rejects(f.field('arm'))
 await f.restart()
 const {ticket}=await f.guest({action:'resume',automatic:true},f.credential)
 assert.ok(ticket)
 await f.guest({action:'display',enable:true},ticket)
 assert.ok((await f.manage('list')).devices[0].grant)
 await assert.rejects(f.manage('request',{id:f.id}))
})
