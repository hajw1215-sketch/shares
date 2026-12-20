import {runBatch} from '../developer/audit.mjs'
import {used} from '../field/metrics.mjs'
import {invitationQR} from '../developer/qr.mjs'
import {runInNewContext} from 'node:vm'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { serve } from '../developer/dashboard.mjs'
import { destinations, recorder } from '../developer/incidents.mjs'
import { report, reportCsv, incidentBook, formatAlert } from '../docs/fleet.js'

const request = (app, path, token, data, extra={}) => fetch(app.url+path,{
  method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,
  headers:{origin:app.url,'Content-Type':'application/json','X-ShareS':'dashboard',
    ...(token?{Authorization:'Bearer '+token}:{}), ...extra}
})
async function login(app,name,password,code) {
  const reply = await request(app,'/login',null,{name,password,code})
  assert.equal(reply.status,200)
  return (await reply.json()).token
}
const fake = () => {
  const ticket = {id:randomUUID(),revision:'stable',digest:'a'.repeat(64)}
  let live = false
  return {id:'aa',allowRecovery:true,exchange:async ({op,incident})=>{
    if (op==='resume' && incident===ticket.id) live = true
    if (op==='logs') return {ok:true,entries:[]}
    return live ? {ok:true,active:'stable',digest:ticket.digest,rendered:'Total 12.50'} :
      {ok:false,recovery:ticket}
  }}
}
test('setup requires the private code. Login and revocation protect reads, actions and user changes',async t=>{
  const dir = await mkdtemp(join(tmpdir(),'shares-access-'))
  const accountFile = join(dir,'accounts.json')
  const start = ()=>serve([fake()],{accountFile})
  let app = await start()
  t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true})})
  const pw = randomUUID()
  assert.equal((await request(app,'/state')).status,401)
  assert.equal((await request(app,'/fleet')).status,401)
  const page = await (await fetch(app.url)).text()
  assert.ok(page.includes('data-setup="yes"') && !page.includes(app.setup))
  assert.equal((await request(app,'/login',null,{name:'owner',password:pw})).status,401)
  const admin = await login(app,'owner',pw,app.setup)
  assert.equal((await request(app,'/users',admin,{action:'remove',name:'owner'})).status,403)
  const add = {action:'create',role:'viewer',name:'shift',password:randomUUID()}
  const created = await request(app,'/users',admin,add)
  assert.deepEqual(await created.json(),[{name:'owner',role:'admin'},{name:'shift',role:'viewer'}])
  const viewer = await login(app,'shift',add.password)
  assert.equal((await request(app,'/users',viewer)).status,403)
  assert.equal((await request(app,'/users',viewer,{...add,role:'admin'})).status,403)
  const [limited] = await (await request(app,'/fleet',viewer)).json()
  assert.equal(limited.recovery,undefined)
  const [full] = await (await request(app,'/state',admin)).json()
  const restore = token=>request(app,'/resume',token,{}, {'X-Device':'aa','X-Incident':full.recovery.id})
  assert.equal((await restore(viewer)).status,403)
  assert.equal((await request(app,'/users',admin,{name:'shift',action:'role',role:'operator'})).status,200)
  assert.equal((await request(app,'/fleet',viewer)).status,401)
  const operator = await login(app,'shift',add.password)
  assert.equal((await request(app,'/users',operator)).status,403)
  assert.equal((await restore(operator)).status,204)
  assert.equal((await request(app,'/users',admin,{action:'remove',name:'shift'})).status,200)
  assert.equal((await request(app,'/fleet',operator)).status,401)
  assert.equal((await request(app,'/logout',admin,{})).status,204)
  assert.equal((await request(app,'/state',admin)).status,401)
  assert.ok(!(await readFile(accountFile,'utf8')).includes(pw))
  await app.close()
  app = await start()
  assert.equal(app.setup,null)
  const fresh = await login(app,'owner',pw)
  assert.equal((await request(app,'/state',fresh)).status,200)
  assert.equal((await request(app,'/state',admin)).status,401)
})

test('login is origin-bound, rate limited and never accepts a short initial password',async t=>{
  const app = await serve([fake()])
  t.after(()=>app.close())
  const data = {name:'owner',password:'short',code:app.setup}
  assert.equal((await request(app,'/login',null,data,{origin:'https://example.org'})).status,403)
  for (let i=0;i<6;i++) assert.equal((await request(app,'/login',null,data)).status,401)
  assert.equal((await request(app,'/login',null,data)).status,429)
})

const cfg = {SHARES_TELEGRAM_TOKEN:'123456789:'+ 'A'.repeat(32),SHARES_TELEGRAM_CHAT:'-101',
  SHARES_DISCORD_WEBHOOK:'https://discord.com/api/webhooks/123456789/'+ 'B'.repeat(40)}
test('channel fan-out validates provider replies, persists partial failures and keeps secrets out of events',async()=>{
  const calls = []
  const notify = destinations(cfg,async (url,options)=>{
    calls.push({url:String(url),...options,body:JSON.parse(options.body)})
    return Response.json(String(url).includes('telegram')?{ok:true,result:{message_id:42}}:{message:'rejected'})
  })
  const log = await recorder({id:'adbeef01'},{notify})
  log.sample({state:'offline'})
  log.sample({state:'offline'})
  await log.drain()
  assert.equal(calls.length,2)
  const [telegram,discord] = calls
  assert.ok(telegram.url.endsWith('/sendMessage'))
  assert.equal(telegram.body.chat_id,'-101')
  assert.equal(telegram.body.text,discord.body.content)
  assert.match(telegram.body.text,/adbeef01 · Connection loss · opened/)
  assert.ok(discord.url.endsWith('?wait=true'))
  assert.equal(discord.redirect,'error')
  assert.deepEqual(discord.body.allowed_mentions,{parse:[]})
  const view = log.view()
  assert.deepEqual(view.events[0].channels,{telegram:'sent',discord:'failed'})
  assert.equal(view.events[0].delivery,'failed')
  assert.doesNotMatch(JSON.stringify(view),/123456789|-101|discord\.com|AAAA|BBBB/)
  const saved = incidentBook()
  saved.events = view.events
  assert.deepEqual(incidentBook(saved).events,view.events)
  const second = destinations(cfg,async url=>Response.json(String(url).includes('telegram')?{ok:false}:{id:'12345'}))
  assert.deepEqual(await second({device:'station',at:0,kind:'worker',change:'opened',ms:null}),{telegram:'failed',discord:'sent'})
  assert.match(formatAlert({device:'1',at:0,kind:'worker',change:'cleared',ms:3400}),/3.4 s/)
})

test('notification endpoints are explicit and cannot be redirected through alternate hosts',()=>{
  for (const env of [{},{SHARES_TELEGRAM_CHAT:'12345'},{...cfg,SHARES_TELEGRAM_TOKEN:'bad'},
    {...cfg,SHARES_DISCORD_WEBHOOK:cfg.SHARES_DISCORD_WEBHOOK.replace('discord.com','example.org')},
    {...cfg,SHARES_DISCORD_WEBHOOK:cfg.SHARES_DISCORD_WEBHOOK+'?thread_id=1'}]) assert.throws(()=>destinations(env))
})

test('report uses rolling windows and a weighted mean over cleared worker incidents only',()=>{
  const now = 8*86400000
  const event = (kind,change,ms=null,at=now)=>({at,kind,change,ms,delivery:'off'})
  const devices = [{id:'01',events:[event('worker','opened'),event('worker','cleared',2000),event('link','cleared',40000),
    event('worker','opened',null,now-86400001),event('held','observed')]},
    {id:'02',events:[event('worker','cleared',4000),event('worker','cleared',6000),event('verified','observed',9999),
      {...event('link','opened'),delivery:'failed'}]}]
  const daily = report(devices,1,now)
  assert.deepEqual(daily.totals,{worker:1,link:1,restored:3,meanMs:4000,verified:1,held:1,failedAlerts:1})
  assert.equal(report(devices,7,now).totals.worker,2)
  assert.equal(report([],30,now).totals.meanMs,null)
  assert.match(reportCsv(daily),/id-ALL,1,1,3,4000,1,1,1/)
  assert.equal(reportCsv(daily).trim().split('\r\n').length,4)
})

test('host resource percentages are bounded and distinguish missing readings from zero',()=>{
  assert.equal(used(100,100),0)
  assert.equal(used(100,0),100)
  assert.equal(used(3,1),66.7)
  for (const pair of [[0,0],[3,4],[100,-1],[NaN,0]]) assert.equal(used(...pair),null)
})

test('QR issued on the server decodes with the bundled offline reader and rejects unrelated data',async()=>{
  const src = await Promise.all(['qr-reader.js','operations.js'].map(file=>
    readFile(new URL('../docs/'+file,import.meta.url),'utf8')))
  const scan = runInNewContext(src.join('\n')+'\nreadInvite')
  const make = data=>{
    const qr=invitationQR(data)
    const width=(qr.getModuleCount()+8)*6
    const pixels=new Uint8ClampedArray(width*width*4).fill(255)
    for (let y=24;y<width-24;y++) for (let x=24;x<width-24;x++) {
      if (qr.isDark(Math.floor(y/6)-4,Math.floor(x/6)-4)) {
        const i=4*(y*width+x)
        pixels.fill(0,i,i+3)
      }
    }
    assert.match(qr.createDataURL(6),/^data:image\/gif;base64,/)
    return {width,height:width,getContext:()=>({getImageData:()=>({data:pixels})})}
  }
  const real={id:'fedcba98',code:'abcdef1234567890'}
  const image=make(real)
  assert.deepEqual({...scan(image,false)},real)
  assert.throws(()=>scan(image,true))
  assert.throws(()=>scan(make({...real,id:'no-match'}),false))
  assert.equal(scan(make({id:'04',code:'DEMO-04'}),true).id,'04')
})

test('batch work is bounded, isolated, ordered and validated before dispatch',async()=>{
  const items=Array.from({length:12},(_,i)=>({id:String(i).padStart(8,'0')}))
  let count=0, max=0
  const rows=await runBatch(items,async item=>{
    count++
    max=Math.max(max,count)
    await wait(5)
    count--
    if (item===items[4]) throw Error()
    return 'verified'
  })
  assert.equal(max,3)
  assert.deepEqual(rows.map(r=>r.id),items.map(r=>r.id))
  assert.equal(rows[4].result,'unconfirmed')
  assert.equal(rows.filter(r=>r.result==='verified').length,11)
  for (const bad of [[],[items[0],items[0]],[...items,{id:'00009999'}],[null]])
    await assert.rejects(runBatch(bad,()=>assert.fail()))
})

test('Pushover accepts incident transitions only once, confirms status and stores no credentials',async()=>{
  const settings={SHARES_PUSHOVER_TOKEN:'X'.repeat(30),SHARES_PUSHOVER_USER:'Y'.repeat(30)}
  const sent=[]
  const notify=destinations(settings,async (url,options)=>{
    sent.push([String(url),options.redirect,JSON.parse(options.body)])
    return Response.json({status:sent.length===1 ? 1:0,request:'provider-id'})
  })
  const log=await recorder({id:'face0011'},{notify})
  for (const state of ['unavailable','unavailable','online','online']) log.sample({state})
  await log.drain()
  assert.equal(sent.length,2)
  assert.equal(sent[0][0],'https://api.pushover.net/1/messages.json')
  assert.equal(sent[0][1],'error')
  assert.match(sent[0][2].message,/Worker outage · opened/)
  assert.match(sent[1][2].message,/Worker outage · cleared/)
  const view=log.view()
  assert.deepEqual(view.events.map(e=>e.channels.pushover),['failed','sent'])
  assert.doesNotMatch(JSON.stringify(view),/XXXXX|YYYYY|provider-id/)
  const book=incidentBook()
  book.events=view.events
  assert.equal(incidentBook(book).events[1].channels.pushover,'sent')
  assert.throws(()=>destinations({...settings,SHARES_PUSHOVER_USER:''}))
  assert.throws(()=>destinations({...settings,SHARES_PUSHOVER_TOKEN:'invalid'}))
})
