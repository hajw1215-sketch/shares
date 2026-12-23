import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { openScreen,room } from '../field/screen.mjs'
import { screenBroker } from '../developer/screens.mjs'
import { scopedSDP,member } from '../shared/screen.mjs'
import { serve } from '../developer/dashboard.mjs'
import { adminHeaders } from '../tools/session-fixture.mjs'

const self='100.88.10.1',peer='100.88.10.2',id='0123abcd'
const desc=direction=>['v=0','o=- 10 2 IN IP4 127.0.0.1','s=-','t=0 0','m=video 58301 UDP/TLS/RTP/SAVPF 96',
  'c=IN IP4 192.168.1.1','a=fingerprint:sha-256 '+Array(32).fill('BB').join(':'),'a='+direction,
  'a=candidate:101 1 udp 2130706431 private.local 58301 typ host generation 0',
  'a=candidate:102 1 udp 2111111111 192.168.1.2 58302 typ host',''].join('\r\n')
const offer=desc('recvonly'),answer=desc('sendonly')
const admin={name:'admin',role:'admin',token:'test1'},operator={name:'operator',role:'operator',token:'test2'}

test('both devices must be online on the paired Tailscale addresses',()=>{
  const data={BackendState:'Running',Self:{Online:true,TailscaleIPs:[self]},Peer:{other:{Online:true,TailscaleIPs:[peer]}}}
  assert.ok(member(data,self,peer))
  for (const p of [self,'100.128.0.2','10.0.0.4','127.0.0.1',undefined]) assert.ok(!member(data,self,p))
  assert.ok(!member({...data,BackendState:'Stopped'},self,peer))
  data.Peer.other.Online=false
  assert.ok(!member(data,self,peer))
})
test('a single video track can only use paired host UDP candidates',()=>{
  const scoped=scopedSDP(offer,'recvonly',self)
  assert.ok(scoped.includes(self+' 58301 typ host'))
  assert.doesNotMatch(scoped,/192\.168|private.local/)
  assert.equal(scopedSDP(scoped,'recvonly',self),scoped)
  for (const bad of [answer,offer+'m=audio 9 RTP/AVP 0\r\n',offer+'m=application 9 DTLS/SCTP 5000\r\n',
    offer+'a=sendrecv\r\n',offer.replace('private.local','8.8.8.8'),offer.replace('58301 typ','80 typ'),
    offer.replace('udp','tcp'),offer+'a=remote-candidates:1 1.1.1.1 8000\r\n','a'.repeat(22000)])
    assert.throws(()=>scopedSDP(bad,'recvonly',self))
})
function fixture(t) {
  let time=50000,online=true,loggedIn=true
  const check=async()=>online,now=()=>time
  const host=room({self:peer,peer:self,check,now})
  const log=[]
  const source={id,screen:{self,peer},exchange:packet=>host.remote(packet)}
  const server=screenBroker({sources:[source],devices:[{get:()=>({screenReady:host.ready()})}],
    audit:{record:async(...row)=>{log.push(row)}},check,now})
  const use=(data,user=admin)=>server.use({id,...data},user,async()=>loggedIn)
  const local=()=>host.local({action:'status'})
  t.after(async()=>{await server.close();host.close()})
  return {local,use,host,server,log,advance:ms=>{time+=ms},revoke:()=>{loggedIn=false},offline:()=>{online=false}}
}
test('field consent binds a single viewer session, grant is per device and revocable',async t=>{
  const {local,use,host,log}=fixture(t)
  assert.equal((await use({action:'start',offer})).state,'absent')
  local()
  await assert.rejects(use({action:'start',offer},operator))
  await assert.rejects(use({action:'operators',allow:true},operator))
  await assert.rejects(use({action:'start',offer},{...operator,role:'viewer'}))
  await use({action:'operators',allow:true})
  const result=await use({action:'start',offer},operator)
  assert.equal(result.state,'pending')
  assert.equal(result.answer,undefined)
  assert.equal(local().name,operator.name)
  assert.equal((await use({action:'start',offer})).state,'busy')
  const poll={action:'poll',session:result.session}
  await assert.rejects(use(poll,admin))
  assert.throws(()=>host.local({action:'answer',id:'wrong',answer}))
  host.local({action:'answer',id:result.session,answer})
  assert.throws(()=>host.local({action:'answer',id:result.session,answer}))
  const live=await use(poll,operator)
  assert.equal(live.state,'sharing')
  assert.ok(live.answer.includes(peer))
  assert.equal((await use(poll,operator)).answer,undefined)
  await use({action:'operators',allow:false})
  assert.equal(local().state,'idle')
  await assert.rejects(use(poll,operator))
  assert.doesNotMatch(JSON.stringify(log),/candidate|private.local|test1|test2|fingerprint/)
})
test('four concurrent slots are isolated and a stopped slot can be reused',async t=>{
  const rooms=Array.from({length:5},()=>room({self:peer,peer:self,check:async()=>true}))
  const sources=rooms.map((r,n)=>({id:'field'+n,screen:{self,peer},exchange:r.remote}))
  const broker=screenBroker({sources,devices:rooms.map(()=>({get:()=>({screenReady:true})})),
    audit:{record:async()=>{}},check:async()=>true})
  t.after(async()=>{await broker.close();for(const r of rooms) r.close()})
  const status=i=>rooms[i].local({action:'status'})
  const request=(i,action='start',session)=>broker.use({action,id:sources[i].id,offer,session},admin,async()=>true)
  rooms.forEach((_,i)=>status(i))
  const calls=await Promise.all([0,1,2,3].map(i=>request(i)))
  assert.ok(calls.every(c=>c.state==='pending'))
  assert.equal(new Set(calls.map(c=>c.session)).size,4)
  assert.equal((await request(4)).state,'busy')
  await assert.rejects(request(1,'stop',calls[0].session))
  await request(0,'stop',calls[0].session)
  assert.equal(status(0).state,'idle')
  assert.equal(status(1).state,'pending')
  assert.equal((await request(4)).state,'pending')
})

test('a lost browser, declined request, permission loss and network loss end the lease',async t=>{
  for (const mode of ['decline','absent','logout','network','revoke']) {
    const f=fixture(t)
    f.local()
    const {session}=await f.use({action:'start',offer})
    if (mode==='decline') f.host.local({action:'stop',id:session})
    if (mode==='absent') f.advance(17000)
    if (mode==='logout') {f.revoke();await f.server.sweep()}
    if (mode==='network') {f.offline();assert.equal((await f.use({action:'poll',session})).state,'network')}
    if (mode==='revoke') await f.use({action:'revoke'})
    assert.equal(f.local().state,'idle')
    assert.throws(()=>f.host.local({action:'answer',id:session,answer}))
  }
})
test('field approval and live sharing have absolute deadlines even with heartbeats',async t=>{
  for (const approve of [false,true]) {
    const f=fixture(t)
    f.local()
    const {session}=await f.use({action:'start',offer})
    if (approve) f.host.local({action:'answer',id:session,answer})
    const duration=approve?600000:90000
    for(let i=0;i<duration;i+=10000) {
      f.local()
      await f.use({action:'poll',session})
      f.advance(10000)
    }
    assert.equal(f.local().state,'idle')
  }
})
test('loopback field UI needs a private fragment, exact origin and an explicit local POST',async t=>{
  const s=await openScreen({SHARES_BIND_ADDRESS:peer,SHARES_CENTER_ADDRESS:self})
  t.after(()=>s.close())
  const {origin,hash}=new URL(s.url)
  const headers={origin,'Content-Type':'application/json',Authorization:'Bearer '+hash.slice(1)}
  const post=h=>fetch(origin+'/consent',{method:'POST',headers:{...headers,...h},body:'{"action":"status"}'})
  const doc=await fetch(origin)
  assert.match(doc.headers.get('content-security-policy'),/frame-ancestors 'none'/)
  assert.ok(!(await doc.text()).includes(hash))
  assert.equal((await post({Authorization:''})).status,403)
  assert.equal((await post({origin:'https://example.org'})).status,403)
  assert.equal(s.ready(),false)
  assert.equal((await(await post({})).json()).state,'idle')
  assert.ok(s.ready())
  await assert.rejects(openScreen({SHARES_BIND_ADDRESS:'127.0.0.1',SHARES_CENTER_ADDRESS:self}))
})
test('console rejects viewer, unauthenticated, cross-origin and unpaired requests',async t=>{
  const audit={record:async()=>{},drain:async()=>{}}
  const app=await serve([],{center:{},audit})
  t.after(()=>app.close())
  const headers={...await adminHeaders(app),origin:app.url,'Content-Type':'application/json'}
  const post=(path,obj,h={})=>fetch(app.url+path,{method:'POST',headers:{...headers,...h},body:JSON.stringify(obj)})
  const view={name:'guest',role:'viewer',password:randomUUID()}
  await post('/users',{action:'create',...view})
  const viewer=await (await post('/login',view)).json()
  assert.equal((await post('/screens',{action:'info'},{Authorization:'Bearer '+viewer.token})).status,403)
  assert.equal((await post('/screens',{action:'info'},{Authorization:''})).status,401)
  assert.equal((await post('/screens',{action:'info'},{origin:'http://127.0.0.1:1'})).status,403)
  assert.equal((await post('/screens',{action:'start',offer,id})).status,409)
  assert.deepEqual(await (await post('/screens',{action:'info'})).json(),[])
})
