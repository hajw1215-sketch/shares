import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {desk,portal} from '../developer/desk.mjs'

test('Inbox ZIP is offered only to the designated active saved guest with AI permission',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'shares-inbox-package-'))
 const env={}
 const open=()=>desk({dir,env,identity:()=> 'a'.repeat(64),ai:{model:'test'},audit:{record:async()=>{}}})
 let hub=await open()
 t.after(async()=>{hub.close();await rm(dir,{recursive:true,force:true})})
 const admin=(action,more)=>hub.controller({action,...more},{name:'host',role:'admin',mfa:true},async()=>true)
 async function enroll(){
   const {ticket,pin}=await hub.guest({action:'new'})
   const {id}=await admin('link',{pin,label:'Same name',save:true,ai:true})
   const {credential}=await hub.guest({action:'accept',ai:true,save:true,automatic:true},ticket)
   return {id,ticket,credential}
 }
 const a=await enroll(),b=await enroll()
 await assert.rejects(hub.guest({action:'downloadInbox'},a.ticket))
 hub.close()
 const bytes=Buffer.from('504b0304616263','hex')
 env.SHARES_INBOX_PACKAGE=join(dir,'fixture.zip')
 await writeFile(env.SHARES_INBOX_PACKAGE,bytes)
 env.SHARES_INBOX_DEVICE=a.id
 env.SHARES_INBOX_SHA256='0'.repeat(64)
 await assert.rejects(open())
 env.SHARES_INBOX_SHA256=createHash('sha256').update(bytes).digest('hex')
 hub=await open()
 const app=await portal(hub)
 t.after(()=>app.close())
 const api=(secret,action='downloadInbox')=>fetch(app.url+'/join',{method:'POST',headers:{
   Origin:app.url,Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({action})})
 const resume=async r=>(await hub.guest({action:'resume',automatic:true},r.credential)).ticket
 const ok=await resume(a),other=await resume(b)
 for(const key of [undefined,a.credential,a.ticket,other,(await hub.guest({action:'new'})).ticket]){
    assert.equal((await api(key)).status,409)
 }
 assert.equal((await fetch(app.url+'/ShareS-Inbox-1.9.0.zip')).status,403)
 assert.equal((await (await api(other,'status')).json()).inbox,undefined)
 assert.equal((await (await api(ok,'status')).json()).inbox,env.SHARES_INBOX_SHA256)
 const res=await api(ok)
 assert.equal(res.headers.get('content-type'),'application/zip')
 assert.match(res.headers.get('cache-control'),/no-store/)
 assert.deepEqual(Buffer.from(await res.arrayBuffer()),bytes)
 const id=a.id
 await admin('permissions',{id,operators:false,ai:false})
 assert.equal((await api(ok)).status,409)
 await admin('permissions',{id,operators:false,ai:true})
 await admin('revoke',{id})
 assert.equal((await api(ok)).status,409)
 await admin('reconnect',{id})
 const renewed=await resume(a)
 assert.equal((await api(renewed)).status,200)
 await admin('remove',{id})
 assert.equal((await api(renewed)).status,409)
})

test('the guest button requires a click and checks the ZIP before saving',async()=>{
 const html=await readFile(new URL('../docs/join.html',import.meta.url),'utf8')
 const source=await readFile(new URL('../docs/join.js',import.meta.url),'utf8')
 const elements=Object.fromEntries([...html.matchAll(/ id="(\w+)"/g)].map(m=>[m[1],{}]))
 const downloads=[],requests=[]
 let offered=false,corrupt=true,desktop
 const ref='a'.repeat(32),tag='ABCDEF01',filename='ShareS-Inbox-Setup-'+ref+'.exe'
 const data=Buffer.from('test package')
 const inbox=createHash('sha256').update(data).digest('hex')
 const document={getElementById:id=>elements[id],body:{append(){}},createElement:()=>({
   click(){downloads.push(this.download)},remove(){}
 })}
 let tick
 runInNewContext(source,{document,navigator:{language:'en'},localStorage:{getItem:k=>k==='shares.browser.v1'?'registered':null},
   addEventListener(){},setInterval(fn){tick=fn},setTimeout(){},clearTimeout(){},AbortSignal,AbortController,Blob,crypto,
   URL:{createObjectURL:()=> 'blob:fixture'},workbench:()=>({reset(){},update(){}}),
   fetch:async(path,req)=>{
     const {action}=JSON.parse(req.body)
     requests.push([action,req.headers.Authorization])
     if(action==='resume')return Response.json({ticket:'active'})
     if(action==='watch')return new Response(null,{status:409})
     if(action==='status')return Response.json({device:{registered:true,label:'Studio'},desktop,inbox:offered?inbox:undefined,aiOnly:true})
     if(action==='setupDecision'){
       const decision=JSON.parse(req.body)
       assert.equal(decision.tag,tag)
       assert.equal(decision.ref,ref)
       assert.equal(decision.approve,true)
       return Response.json({ok:true})
     }
     if(action==='downloadInbox'&&desktop)return new Response(data,{headers:{'content-type':'application/octet-stream','content-disposition':'attachment; filename="'+filename+'"'}})
     if(action==='downloadInbox')return new Response(corrupt?'other':data,{headers:{'content-type':'application/zip'}})
     throw Error('unexpected action')
   }})
 await elements.resume.onclick()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(elements.desktopInbox.hidden,true)
 offered=true
 tick()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(elements.desktopInbox.hidden,false)
 assert.equal(requests.some(([a])=>a==='downloadInbox'),false)
 await elements.downloadInbox.onclick()
 assert.equal(downloads.length,0)
 corrupt=false
 await elements.downloadInbox.onclick()
 assert.deepEqual(requests.at(-1),['downloadInbox','Bearer active'])
 assert.deepEqual(downloads,['ShareS-Inbox-1.9.0.zip'])
 desktop={installed:false,online:false}
 const refresh=async()=>{tick();await new Promise(resolve=>setImmediate(resolve))}
 await refresh()
 assert.equal(elements.zipHelp.hidden,true)
 await elements.downloadInbox.onclick()
 assert.equal(downloads.at(-1),filename)
 desktop.setup={ref,tag,startup:true}
 await refresh()
 assert.equal(elements.setupConfirm.hidden,false)
 assert.equal(elements.setupTag.textContent,tag)
 assert.ok(!requests.some(([a])=>a==='setupDecision'))
 await elements.allowSetup.onclick()
 assert.deepEqual(requests.at(-1),['setupDecision','Bearer active'])
 desktop={installed:true,online:true}
 await refresh()
 assert.equal(elements.setupConfirm.hidden,true)
 assert.equal(elements.downloadInbox.hidden,true)
 assert.match(elements.setupState.textContent,/Inbox connected/)
})

test('Inbox upgrade uses one browser decision, one device row and an independent receive-only app',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'shares-approval-'))
 const env={SHARES_INBOX_FORMAT:'setup'}
 const engine={list:[{id:'llama'}],prepare:()=>async()=>({text:'Inbox test'})}
 let clock=100000
 const open=()=>desk({dir,env,now:()=>clock,identity:()=> 'a'.repeat(64),engine,audit:{record:async()=>{}}})
 let hub=await open()
 t.after(async()=>{hub.close();await rm(dir,{recursive:true,force:true})})
 const guest=(action,key,data={})=>hub.guest({action,...data},key)
 const admin=(action,extra)=>hub.controller({action,...extra},{name:'host',role:'admin',mfa:true},async()=>true)
 async function pair(){
   const {pin,ticket}=await guest('new')
   const {id}=await admin('link',{pin,label:'Studio',save:true,ai:true})
   const {credential}=await guest('accept',ticket,{ai:true,save:true,automatic:true})
   return {id,credential}
 }
 const a=await pair(),b=await pair(),id=a.id
 const bytes=Buffer.from('MZ test fixture')
 hub.close()
 env.SHARES_INBOX_PACKAGE=join(dir,'test.exe')
 await writeFile(env.SHARES_INBOX_PACKAGE,bytes)
 env.SHARES_INBOX_DEVICE=id
 env.SHARES_INBOX_SHA256=createHash('sha256').update(bytes).digest('hex')
 hub=await open()
 const resume=async key=>(await guest('resume',key,{automatic:true})).ticket
 const browser=await resume(a.credential),other=await resume(b.credential)
 await assert.rejects(guest('downloadInbox',other))
 const screen=await portal(hub)
 t.after(()=>screen.close())
 const response=await fetch(screen.url+'/join',{method:'POST',headers:{Origin:screen.url,
   'Content-Type':'application/json',Authorization:'Bearer '+browser},body:JSON.stringify({action:'downloadInbox'})})
 const ref=response.headers.get('content-disposition').match(/Setup-([a-f0-9]{32})/)[1]
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes)
 await assert.rejects(guest('setupStart',null,{ref:'bad'}))
 const s=await guest('setupStart',null,{ref,startup:true})
 await assert.rejects(guest('setupStart',null,{ref}))
 assert.ok((await guest('setupPoll',s.wait)).pending)
 const decision={ref,tag:s.tag,approve:true}
 const pending=(await guest('status',browser)).desktop.setup
 assert.equal(pending.startup,true)
 assert.equal(pending.tag,s.tag)
 assert.equal(pending.wait,undefined)
 await assert.rejects(guest('setupDecision',other,decision))
 await assert.rejects(guest('setupDecision',browser,{...decision,tag:'incorrect'}))
 await guest('setupDecision',browser,{...decision,approve:false})
 await assert.rejects(guest('setupPoll',s.wait))
 const begin=async()=>{
   const {ref}=await guest('downloadInbox',browser)
   const {wait,tag}=await guest('setupStart',null,{ref})
   return {wait,approve:()=>guest('setupDecision',browser,{ref,tag,approve:true})}
 }
 const stale=await begin()
 for(let i=0;i<10;i++){clock+=19000;await guest('status',browser)}
 await assert.rejects(stale.approve())
 const disabled=await begin()
 await admin('permissions',{id,ai:false,operators:false})
 await assert.rejects(disabled.approve())
 await admin('permissions',{id,ai:true,operators:false})
 const next=await begin()
 await next.approve()
 await assert.rejects(next.approve())
 const {credential}=await guest('setupPoll',next.wait)
 assert.notEqual(credential,a.credential)
 await assert.rejects(guest('setupPoll',next.wait))
 await assert.rejects(guest('downloadInbox',browser))
 const inbox=await resume(credential)
 for(const action of ['submit','send','automatic','arm','downloadInbox','ad'])await assert.rejects(guest(action,inbox))
 await guest('display',inbox,{enable:true})
 const list=await admin('list')
 assert.equal(list.devices.length,2)
 const device=list.devices.find(d=>d.id===id)
 assert.ok(device.inboxOnline&&device.browserOnline&&device.grant)
 const job=await admin('dispatch',{id,grant:device.grant,mode:'draft',lang:'ko',input:'sample'})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal((await guest('result',inbox,job)).text,'Inbox test')
 await assert.rejects(guest('result',browser,job))
 await guest('shown',inbox,job)
 assert.ok((await admin('list')).jobs[0].shown)
 await guest('leave',browser)
 assert.ok((await admin('list')).devices[0].inboxOnline)
 await admin('revoke',{id})
 await assert.rejects(guest('status',inbox))
 assert.equal((await guest('resume',credential)).state,'paused')
 await admin('reconnect',{id})
 hub.close();hub=await open()
 const app2=await resume(credential)
 const web2=await resume(a.credential)
 await admin('unlinkInbox',{id})
 await assert.rejects(guest('status',app2))
 await assert.rejects(resume(credential))
 assert.ok((await guest('status',web2)).device.registered)
})
