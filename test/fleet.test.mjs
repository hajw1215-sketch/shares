import { adminHeaders } from '../tools/session-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { incidentBook, track, recommend } from '../docs/fleet.js'
import { recorder, webhook } from '../developer/incidents.mjs'
import { loadFleet, serve } from '../developer/dashboard.mjs'

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(),'shares-fleet-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}

test('independent outage clocks survive offline and empty agents without premature worker recovery',()=>{
  const b = incidentBook()
  for (const [state,at] of [['unavailable',1],['unavailable',2],['offline',3],['offline',4],['idle',6],['online',9]])
    track(b,{state},at,'preview')
  assert.deepEqual(b.events.map(r=>[r.kind,r.change,r.ms]),[
    ['worker','cleared',8],['idle','observed',null],['link','cleared',3],['link','opened',null],['worker','opened',null]
  ])
  for (let i=1;i<151;i++) track(b,{state:i%2?'offline':'online'},100+i,'preview')
  assert.equal(b.events.length,100)
  assert.deepEqual(incidentBook(b),b)
})

test('the journal is durable across restarts and webhook delivery is minimal, ordered and deduplicated',async t=>{
  const directory = await folder(t)
  const messages = []
  const receiver = createServer(async (req,res)=>{
    let data = ''
    for await (const part of req) data += part
    messages.push(JSON.parse(data))
    res.writeHead(204).end()
  })
  receiver.listen(0,'127.0.0.1')
  await once(receiver,'listening')
  t.after(()=>receiver.close())
  const notify = webhook('http://127.0.0.1:'+receiver.address().port+'/private')
  const source = {id:'abcdef01',pin:'abcdef01'.repeat(8),site:'secret'}
  const make = ()=>recorder(source,{directory,notify})
  const first = await make()
  first.sample({state:'unavailable',recovery:{id:'secret'},last:{revision:'secret'}})
  await first.drain()
  const second = await make()
  second.sample({state:'unavailable'})
  second.sample({state:'online',price:'12.50'})
  await second.drain()
  assert.deepEqual(messages.map(m=>m.change),['opened','cleared'])
  assert.deepEqual(Object.keys(messages[0]).sort(),['at','change','device','kind','ms'])
  const disk = await readFile(join(directory,source.pin+'.json'),'utf8')
  assert.doesNotMatch(disk+JSON.stringify(messages),/secret|12\.50|private|abcdef01abcdef01/)
  assert.deepEqual((await make()).view().events.map(e=>e.delivery),['sent','sent'])
})

test('invalid history remains intact and the live monitor falls back to memory',async t=>{
  const directory = await folder(t)
  const file = join(directory,'51.json')
  await writeFile(file,'broken')
  const log = await recorder({id:'51'},{directory})
  log.sample({state:'offline'})
  await log.drain()
  assert.equal(log.view().storage,'error')
  assert.equal(log.view().events.length,1)
  assert.equal(await readFile(file,'utf8'),'broken')
})

test('webhooks reject credentials, insecure destinations and redirects. Failures do not trigger retries',async t=>{
  for (const url of ['http://example.org','https://user:pass@example.org','file:///x','https://example.org/#key'])
    assert.throws(()=>webhook(url))
  let calls = 0
  const receiver = createServer((req,res)=>{
    calls++
    res.writeHead(307,{location:'/elsewhere'}).end()
  })
  receiver.listen(0,'127.0.0.1')
  await once(receiver,'listening')
  t.after(()=>receiver.close())
  const log = await recorder({id:'02'},{notify:webhook('http://127.0.0.1:'+receiver.address().port)})
  for (let i=0;i<10;i++) log.sample({state:'offline'})
  await log.drain()
  assert.equal(calls,1)
  assert.equal(log.view().events[0].delivery,'failed')
})

test('fleet files resolve relative pairs, require explicit recovery and reject duplicate names',async t=>{
  const dir = await folder(t)
  const path = join(dir,'fleet.json')
  const sample = {name:'서울 01',site:'서울',pair:'a'}
  const pair = (path,allowed)=>({path,allowed})
  await writeFile(path,JSON.stringify([sample,{...sample,name:'Busan',pair:'b',recover:true}]))
  const result = await loadFleet(path,pair)
  assert.deepEqual(result.map(x=>x.allowed),[false,true])
  assert.equal(result[0].path,join(dir,'a'))
  for (const rows of [[sample,sample],[{...sample,recover:'false'}],[{...sample,webhook:'x'}],Array(13).fill(sample)]) {
    await writeFile(path,JSON.stringify(rows))
    await assert.rejects(loadFleet(path,pair))
  }
})

test('a slow device locks only its own actions, with no implicit target in a fleet',async t=>{
  const sent = []
  const {promise,resolve} = Promise.withResolvers()
  const started = Promise.withResolvers()
  const app = await serve(['01','02'].map(id=>({id,action:async ()=>{
    sent.push(id)
    if (id==='01') {started.resolve();await promise}
  },exchange:async()=>({ok:true,active:null,entries:[]})})))
  t.after(()=>{resolve();return app.close()})
  const auth = await adminHeaders(app)
  const post = id=>fetch(app.url+'/repair',{method:'POST',headers:{
    origin:app.url,...auth,...(id?{'X-Device':id}:{})
  },signal:AbortSignal.timeout(3000)})
  assert.equal((await fetch(app.url+'/fleet')).status,403)
  assert.equal((await post()).status,409)
  const slow = post('01')
  await started.promise
  assert.equal((await post('01')).status,409)
  assert.equal((await post('02')).status,204)
  resolve()
  assert.equal((await slow).status,204)
  assert.deepEqual(sent,['01','02'])
})

test('recommendations combine predicted failure, capability and recent incidents without executing an action',()=>{
  const d = {state:'unavailable',recovery:{id:'not-for-model'}}
  const past = [{kind:'worker',change:'opened',at:3},{kind:'worker',change:'opened',at:4}]
  assert.equal(recommend(d,'worker',[],10).plan,'restore')
  assert.equal(recommend(d,'worker',past,10).plan,'escalate')
  assert.equal(recommend(d,'worker',past,3600010).plan,'restore')
  assert.equal(recommend({...d,policy:{phase:'pending'}},'worker',[],10).plan,'wait')
  assert.equal(recommend({...d,state:'offline'},'worker',[],10).plan,'contact')
  assert.equal(recommend({state:'unavailable'},'worker',[],10).plan,'inspect')
  assert.equal(recommend({state:'online'},'sign',[],10).plan,'subtract')
  assert.equal(recommend({state:'online'},'double',[],10).plan,'once')
})

test('twelve independent sources can be monitored together, a thirteenth is rejected',async t=>{
  const sources = Array.from({length:12},(_,i)=>({
    id:'station'+i, exchange:async req=>req.op==='status' ? {ok:true,active:'live'} : {ok:true,entries:[]}
  }))
  const app = await serve(sources)
  t.after(()=>app.close())
  const rows = await (await fetch(app.url+'/fleet',{headers:await adminHeaders(app)})).json()
  assert.equal(rows.length,12)
  assert.ok(rows.every(row=>row.state==='online'))
  await assert.rejects(serve([...sources,{id:'extra'}]),/12/)
})

test('only observed changes trigger notifications and a failed delivery stays visible',async()=>{
  const calls = []
  const log = await recorder({id:'demo'},{notify:async event=>{calls.push(event.kind);throw Error('offline')}})
  for (const phase of ['pending','pending','held','held']) log.sample({state:'unavailable',policy:{phase}})
  log.sample({state:'online',policy:{phase:'armed'}})
  await log.drain()
  assert.deepEqual(calls,['worker','held','worker'])
  assert.ok(log.view().events.every(row=>row.delivery==='failed'))
  const saved = incidentBook()
  track(saved,{state:'offline'},100,'queued')
  assert.equal(incidentBook(saved).events[0].delivery,'unknown')
})
