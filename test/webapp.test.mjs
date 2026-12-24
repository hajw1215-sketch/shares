import test from 'node:test'
import assert from 'node:assert/strict'
import {desk,portal} from '../developer/desk.mjs'
import {runInNewContext} from 'node:vm'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'

test('ShareS web app launches at the registered origin and its assets contain no login data',async t=>{
  const web=await portal({})
  t.after(()=>web.close())
  const res=await fetch(web.url+'/shares.webmanifest')
  assert.match(res.headers.get('content-type'),/application\/manifest\+json/)
  const manifest=await res.json()
  assert.equal(manifest.display,'standalone')
  assert.equal(manifest.start_url,'/')
  assert.equal(manifest.id,'/')
  for(const icon of manifest.icons){
    const r=await fetch(web.url+icon.src)
    assert.equal(r.headers.get('content-type'),'image/png')
    const bytes=Buffer.from(await r.arrayBuffer())
    assert.equal(bytes.readUInt32BE(16)+'x'+bytes.readUInt32BE(20),icon.sizes)
  }
  assert.match(await (await fetch(web.url+'/')).text(),/rel="manifest"/)
  assert.equal((await fetch(web.url+'/shares-worker.js')).status,200)
  assert.equal((await fetch(web.url+'/desk.js')).status,403)
})

test('web app demo needs the matching registration and active receiver, verifies a result fetch and runs once',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'shares-webapp-'))
  const logs=[],trial={until:Date.now()+120000}
  const real=process.env.SHARES_PWA_MODEL_TEST==='1'
  const env={webAppTrial:trial,SHARES_AI_MODEL:'Qwen2.5-1.5B-Instruct',SHARES_AI_PORT:'18717'}
  const engine={list:[{id:'llama'}],prepare:()=>async()=>({text:'Moonlight Café'})}
  const hub=await desk({dir,env,identity:()=> 'b'.repeat(64),audit:{record:async(...args)=>logs.push(args)},...(real?{}:{engine})})
  t.after(async()=>{hub.close();await rm(dir,{recursive:true,force:true})})
  const admin=(action,data={})=>hub.controller({action,...data},{name:'host',role:'admin',mfa:true},async()=>true)
  const {pin,ticket}=await hub.guest({action:'new'})
  const {id}=await admin('link',{pin,label:'Isolated web app test',save:true,ai:true})
  const {credential}=await hub.guest({action:'accept',save:true,ai:true,automatic:true},ticket)
  const call=(action,args={})=>hub.guest({action,...args},ticket)
  const probe=()=>call('webApp',{standalone:true})
  await probe()
  await call('display',{enable:true})
  await probe()
  assert.equal((await call('status')).sample,undefined)
  trial.id=id
  await call('webApp',{standalone:false})
  assert.equal((await call('status')).sample,undefined)
  await probe()
  const sample=(await call('status')).sample
  assert.ok(sample)
  assert.ok((await admin('list')).devices[0].webApp)
  for(let i=0;i<200;i++){
    const j=(await call('status')).work.jobs.find(x=>x.id===sample)
    if(j.state==='done')break
    assert.notEqual(j.state,'failed')
    await delay(150)
  }
  await assert.rejects(call('sampleRendered',{id:sample}))
  assert.ok((await call('result',{id:sample})).text.length)
  await call('sampleRendered',{id:sample})
  await call('sampleRendered',{id:sample})
  assert.equal(logs.filter(x=>x[1]==='browser-webapp-test'&&x[3]==='shown').length,1)
  await call('leave')
  const second=await hub.guest({action:'resume',automatic:true},credential)
  await hub.guest({action:'display',enable:true},second.ticket)
  await hub.guest({action:'webApp',standalone:true},second.ticket)
  assert.equal((await hub.guest({action:'status'},second.ticket)).sample,undefined)
  assert.equal(logs.filter(x=>x[1]==='browser-job-draft'&&x[3]==='started').length,1)
})

test('installed window resumes with existing consent and waits for visible rendering before its receipt',async()=>{
  const read=name=>readFile(new URL('../docs/'+name,import.meta.url),'utf8')
  const html=await read('join.html')
  const ids=Object.fromEntries([...html.matchAll(/ id="(\w+)"/g)].map(m=>[m[1],{}]))
  const requests=[],events={}
  const document={visibilityState:'hidden',getElementById:id=>ids[id]}
  let tick,modeChange
  const mode={matches:false,addEventListener:(type,cb)=>modeChange=cb}
  const data={device:{registered:true,auto:true,label:'Test'},remaining:20000,aiOnly:true,work:{display:true,jobs:[]}}
  const run=async()=>{await tick();await new Promise(resolve=>setImmediate(resolve))}
  const context={
    document,navigator:{language:'en'},matchMedia:()=>mode,AbortSignal,AbortController,Blob,URL,crypto,
    localStorage:{getItem:k=>k==='shares.browser.v1'?'saved':'1'},
    addEventListener:(type,fn)=>events[type]=fn,setInterval(fn){tick=fn},setTimeout(){},clearTimeout(){},
    requestAnimationFrame:callback=>callback(),workbench:({api})=>({reset(){},update(){},listen:enable=>api('display',{enable})}),
    fetch:async(url,req)=>{
      const dataIn=JSON.parse(req.body),action=dataIn.action
      requests.push(action)
      if(action==='resume'){
        assert.equal(dataIn.automatic,true)
        assert.equal(req.headers.Authorization,'Bearer saved')
        return Response.json({ticket:'session'})
      }
      assert.equal(req.headers.Authorization,'Bearer session')
      if(action==='status')return Response.json(data)
      if(action==='watch')return new Response(null,{status:409})
      if(action==='result')return Response.json({text:'Sample café ad'})
      return Response.json({ok:true})
    }
  }
  runInNewContext(await read('join.js'),context)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(requests.slice(0,3),['resume','display','status'])
  assert.equal(ids.webInstall.hidden,false)
  assert.equal(requests.includes('webApp'),false)
  mode.matches=true
  modeChange()
  await run()
  assert.equal(ids.webInbox.hidden,false)
  assert.equal(requests.filter(x=>x==='webApp').length,1)
  data.sample='job'
  data.work.jobs=[{id:'job',state:'done'}]
  await run()
  assert.equal(requests.includes('sampleRendered'),false)
  document.visibilityState='visible'
  await run()
  await run()
  assert.equal(ids.trialResult.textContent,'Sample café ad')
  assert.equal(requests.filter(x=>x==='sampleRendered').length,1)
  events.pagehide()
  assert.equal(requests.at(-1),'leave')
  assert.equal(ids.trialResult.textContent,'')
})
