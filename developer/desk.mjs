import {createHash,randomBytes,randomInt,randomUUID,createHmac} from 'node:crypto'
import {readFile,writeFile,rename,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {body} from './accounts.mjs'
import {providers} from './providers.mjs'
import {jobs} from './jobs.mjs'
import {studio} from './studio.mjs'

const key=()=>randomBytes(32).toString('hex')
const digest=v=>createHash('sha256').update(v).digest('hex')
const check=v=>{if(!v)throw Error('Unavailable')}
const validKey=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const label=v=>typeof v==='string'&&/^[\p{L}\p{N} ._-]{1,40}$/u.test(v)&&v.trim()
const validName=v=>typeof v==='string'&&/^[a-z][a-z0-9_.-]{2,31}$/.test(v)
function video(sdp,direction) {
  check(typeof sdp==='string'&&sdp.length<20000&&sdp.startsWith('v=0')&&/^[\x20-\x7e\r\n]+$/.test(sdp))
  const lines=sdp.trim().split(/\r?\n/)
  const media=lines.filter(l=>l.startsWith('m='))
  const modes=lines.filter(l=>/^a=(sendrecv|inactive|sendonly|recvonly)$/.test(l))
  check(lines.every(l=>/^[a-z]=[^\r\n]*$/.test(l)&&!/^a=(sctp|crypto:|remote-candidates)/i.test(l))
    &&media.length===1&&/^m=video \d+ UDP\/TLS\/RTP\/SAVPF [\d ]+$/.test(media[0])
    &&modes.length===1&&modes[0]==='a='+direction&&lines.indexOf(modes[0])>lines.indexOf(media[0])
    &&lines.some(l=>l.startsWith('a=fingerprint:sha-256 '))&&lines.some(l=>l.startsWith('a=candidate:')))
  return sdp
}
function transport(env) {
  const urls=env.SHARES_TURN_URL,secret=env.SHARES_TURN_SECRET
  if(!urls&&!secret)return ()=>({iceServers:[]})
  check(/^turns?:[a-zA-Z0-9.-]+:\d{1,5}(\?transport=(tcp|udp))?$/.test(urls)&&secret?.length>=24)
  return ()=>{
    const username=Math.ceil(Date.now()/1000+1200)+':'+randomUUID()
    return {iceTransportPolicy:'relay',iceServers:[{urls,username,credential:createHmac('sha1',secret).update(username).digest('base64')}]}
  }
}

export async function desk({dir,audit,identity,active=async()=>true,env={},now=Date.now,ai=studio(env),engine=providers(env)}) {
  const file=join(dir,'browsers.json'),ice=transport(env)
  let saved=[],prior,writing=false,closed=false
  try{prior=await readFile(file,'utf8');saved=JSON.parse(prior)}catch(e){if(e.code!=='ENOENT')throw e}
  check(Array.isArray(saved)&&saved.length<=24&&new Set(saved.map(x=>x.id)).size===saved.length&&
    saved.every(d=>label(d.label)&&validName(d.owner)&&validKey(d.fingerprint)&&validKey(d.binding)&&
      /^[a-f0-9]{16}$/.test(d.id)&&typeof d.ai==='boolean'&&typeof d.operators==='boolean'))
  const rooms=new Map()
  const attempts=[]
  let lastJob=-Infinity
  const log=(who,event,id,result)=>audit.record(who,'browser-'+event,id,result)
  const quick=typeof env.quickConnector==='function'
  const enabled=!!ai||!!engine.list.length
  const cloud=engine.list.some(p=>p.cloud)
  const work=jobs({engine,now,log,active,device:r=>{
    const d=record(r.id)??r.device
    return !closed&&rooms.get(r.id)===r&&r.end>now()&&r.last+22000>now()&&current(d)?d:null
  }})
  async function persist(rows){
    check(!writing&&rows.length<=24)
    writing=true
    const tmp=file+'.'+randomUUID()+'.tmp'
    try{
      const text=JSON.stringify(rows)
      await writeFile(tmp,text,{mode:0o600,flag:'wx',flush:true})
      if(prior!==undefined)check(prior===await readFile(file,'utf8'))
      await rename(tmp,file)
      saved=rows;prior=text
    }finally{writing=false;await unlink(tmp).catch(()=>{})}
  }
  const record=id=>saved.find(d=>d.id===id)
  const current=d=>d&&identity(d.owner)===d.binding
  function stop(r,reason) {
    const c=r?.call
    if(!c)return
    delete r.call
    void log(c.name,'stop',r.id,reason).catch(()=>{})
  }
  function drop(r) {
    if(!r)return
    stop(r,'disconnected')
    r.job?.abort()
    work.drop(r)
    rooms.delete(r.id)
  }
  function allowed(d,user) {
    return current(d)&&(user.role==='admin'&&user.name===d.owner || user.role==='operator'&&d.operators)
  }
  async function sweep(){
    work.refresh()
    for(const r of [...rooms.values()]){
      const d=r.saved?record(r.id):r.device
      const c=r.call
      if(r.end<=now()||r.last+22000<=now()||(r.saved&&!current(d))||
         (r.device&&(!current(d)||!await r.valid()))||(r.invite&&(r.invite.end<=now()||!await r.invite.valid()))) {
        if(rooms.get(r.id)===r)drop(r)
        continue
      }
      if(c&&(c.end<=now()||c.last+14000<=now()||!allowed(d,c)||!await c.valid())&&c===r.call)stop(r,'expired')
    }
  }
  const timer=setInterval(()=>void sweep().catch(()=>{}),2000)
  timer.unref()
  function make(id=randomBytes(8).toString('hex')){
    check(rooms.size<40&&!rooms.has(id))
    const ticket=key()
    const r={id,hash:digest(ticket),end:now()+300000,last:now(),armed:0,used:-Infinity}
    rooms.set(id,r)
    return {r,ticket}
  }
  async function controller(data,user,valid) {
    check(!closed&&user?.mfa&&['admin','operator'].includes(user.role)&&await valid())
    await sweep()
    const admin=user.role==='admin'
    const {action,id}=data
    if(action==='cancelJob'){
      check(admin&&typeof id==='string'&&id)
      work.admin(user.name,id)
      return {ok:true}
    }
    if(action==='list'){
      const devices=[...saved,...[...rooms.values()].filter(r=>r.device).map(r=>r.device)]
      return {quick,model:ai?.model,enabled,cloud,providers:engine.list,jobs:admin?work.admin(user.name):[],devices:devices.filter(d=>admin||allowed(d,user)).map(d=>{
        const r=rooms.get(d.id)
        return {id:d.id,label:d.label,owner:d.owner,operators:d.operators,ai:d.ai,cloud:d.cloud===true,online:!!r,
          registered:!!record(d.id),can:!!allowed(d,user),busy:!!r?.call,armed:r?.armed>now()}
      })}
    }
    if(action==='link'){
      check(!quick||!data.save)
      check(admin&&label(data.label)&&typeof data.pin==='string'&&/^\d{6}$/.test(data.pin))
      while(attempts.length&&attempts[0]+60000<=now())attempts.shift()
      check(attempts.length<6)
      attempts.push(now())
      const entry=[...rooms.values()].find(r=>r.pin===data.pin)
      check(entry)
      delete entry.pin
      await log(user.name,'link',entry.id,'requested')
      check(await valid()&&rooms.get(entry.id)===entry&&entry.end>now())
      entry.invite={owner:user.name,binding:identity(user.name),label:data.label.trim(),ai:enabled&&data.ai===true,
        save:data.save===true,valid,end:now()+90000}
      return {id:entry.id}
    }
    let r=rooms.get(id)
    const d=record(id)??r?.device
    check(d)
    if(action==='remove'||action==='permissions'){
      check(admin&&record(id)&&!writing)
      await log(user.name,action,id,'requested')
      check(await valid()&&record(id)===d)
      if(action==='remove'){
        await persist(saved.filter(x=>x!==d));drop(rooms.get(id))
      } else {
        check(user.name===d.owner&&current(d)&&typeof data.operators==='boolean'&&typeof data.ai==='boolean')
        await persist(saved.map(x=>x===d?{...x,operators:data.operators,ai:enabled&&data.ai,cloud:cloud&&data.ai&&data.cloud===true}:x))
        r=rooms.get(id)
        if(r?.call?.role==='operator'&&!data.operators)stop(r,'revoked')
        if(!data.ai)r?.job?.abort()
        work.refresh()
      }
      return {ok:true}
    }
    if(action==='revoke'&&admin&&r){drop(r);await log(user.name,'disconnect',id,'ok');return {ok:true}}
    check(r&&allowed(d,user))
    if(action==='request'){
      check(!quick)
      check(!r.call&&[...rooms.values()].filter(x=>x.call).length<4)
      const c={id:key(),token:user.token,name:user.name,role:user.role,valid,last:now(),end:now()+90000}
      r.call=c
      try{
        await log(user.name,'view',id,'requested')
        check(await valid()&&r.call===c)
        c.ready=true
        return {session:c.id}
      }catch(e){if(r.call===c)stop(r,'failed');throw e}
    }
    const c=r.call
    check(c&&c.ready&&c.token===user.token&&c.id===data.session)
    if(action==='stop'){stop(r,'ended');return {ok:true}}
    check(action==='poll'||action==='offer')
    if(action==='offer'){
      check(c.accepted&&!c.offer)
      c.offer=video(data.offer,'recvonly')
    }
    c.last=now()
    return {accepted:!!c.accepted,config:c.accepted&&!c.offer?ice():undefined,answer:c.answer}
  }
  async function guest(data,ticket) {
    check(!closed&&await active())
    await sweep()
    const {action}=data
    if(action==='new'){
      check([...rooms.values()].filter(r=>r.pin||r.invite).length<12)
      const {r,ticket}=make()
      do r.pin=String(randomInt(100000,1000000))
      while([...rooms.values()].some(x=>x!==r&&x.pin===r.pin))
      return {ticket,pin:r.pin}
    }
    check(validKey(ticket))
    const hash=digest(ticket)
    if(action==='resume'){
      check(!quick)
      const d=saved.find(v=>v.fingerprint===hash)
      check(current(d))
      const fresh=make(d.id)
      fresh.r.saved=true
      fresh.r.end=now()+8*3600000
      return {ticket:fresh.ticket}
    }
    const r=[...rooms.values()].find(v=>v.hash===hash)
    check(r)
    r.last=now()
    const d=record(r.id)??r.device
    if(action==='leave'){drop(r);return {ok:true}}
    if(action==='forget'&&r.saved&&d){
      await persist(saved.filter(v=>v!==d));drop(r);await log(d.owner,'forget',d.id,'ok');return {ok:true}
    }
    if(action==='accept'){
      const inv=r.invite
      check(inv&&!r.approving&&inv.end>now()&&inv.ai===data.ai&&inv.save===data.save)
      r.approving=true
      const device={id:r.id,label:inv.label,owner:inv.owner,binding:inv.binding,ai:inv.ai,operators:false}
      await log(inv.owner,'accept',r.id,inv.save?'registered':'once')
      check(await inv.valid()&&current(device)&&inv.end>now()&&rooms.get(r.id)===r)
      let credential
      if(inv.save){
        credential=key()
        await persist([...saved,{...device,fingerprint:digest(credential)}])
        r.saved=true
      } else {r.device=device;r.valid=inv.valid}
      r.end=now()+(inv.save?8*3600000:600000)
      delete r.invite
      return {credential}
    }
    const c=r.call
    if(action==='status'){
      const inv=r.invite
      return {quick,invite:inv?{owner:inv.owner,label:inv.label,ai:inv.ai,save:inv.save}:undefined,
        device:d?{label:d.label,owner:d.owner,registered:!!r.saved,model:d.ai?ai?.model:undefined}:undefined,
        work:d?.ai?work.status(r):undefined,
        remaining:r.end-now(),armed:Math.max(0,r.armed-now()),
        call:c?.ready?{id:c.id,name:c.name,auto:r.armed>now()&&c.role==='admin'&&c.name===d.owner,
          accepted:!!c.accepted,offer:c.offer,config:c.offer&&!c.answer?ice():undefined}:undefined}
    }
    check(d&&current(d))
    if(['submit','result','receive','send','cancel','delete'].includes(action))return work.action(r,data)
    if(action==='ad'){
      check(d.ai&&ai&&!r.job&&r.used+10000<=now()&&lastJob+2000<=now())
      const job=r.job=new AbortController()
      lastJob=r.used=now()
      try{
        await log(d.owner,'ad',d.id,'started')
        const output=await ai.write(data,job.signal)
        check(await active()&&rooms.get(d.id)===r&&current(d)&&!job.signal.aborted&&r.end>now()&&(!r.saved||record(r.id)?.ai))
        return output
      }finally{delete r.job}
    }
    if(action==='arm'){
      check(r.saved&&!c)
      r.armed=Math.min(r.end,now()+3600000)
      await log(d.owner,'pre-authorize',d.id,'ok')
      return {ok:true}
    }
    if(action==='disarm'){r.armed=0;stop(r,'local');return {ok:true}}
    check(c?.ready&&c.id===data.session)
    if(action==='decline'){stop(r,'declined');return {ok:true}}
    if(action==='approve'){
      check(!c.accepted&&(!data.auto||r.armed>now()&&c.role==='admin'&&c.name===d.owner))
      await log(c.name,'consent',r.id,data.auto?'pre-approved':'approved')
      check(c===r.call&&await c.valid())
      c.accepted=true
      c.end=Math.min(r.end,now()+600000,data.auto?r.armed:Infinity)
      return {ok:true}
    }
    check(action==='answer'&&c.offer&&!c.answer&&c.accepted)
    c.answer=video(data.answer,'sendonly')
    return {ok:true}
  }
  return {guest,controller,close(){closed=true;clearInterval(timer);for(const r of rooms.values())drop(r)}}
}

// The field listener never serves console APIs. Only a separately configured
// HTTPS proxy may publish it. The admin console remains on loopback.
export async function portal(service,env={},port=0){
  const origin=env.SHARES_JOIN_ORIGIN
  if(origin)check(new URL(origin).origin===origin&&origin.startsWith('https://'))
  const files=new Map()
  for(const name of ['join.html','join.js','workbench.js','paint.js','poster.js','quality.js','desk.css']){
    const path=name==='join.html'?'/':'/'+name
    files.set(path,await readFile(new URL('../docs/'+name,import.meta.url)))
  }
  let url
  const listener=createServer(async(req,res)=>{
    const send=(status,content='',type='text/plain')=>{
      res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Permissions-Policy':'microphone=(), camera=(), display-capture=(self)',
        'Content-Security-Policy':"default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
        'Referrer-Policy':'no-referrer'})
      res.end(content)
    }
    if(!url||req.headers.host!==new URL(url).host||req.headers['sec-fetch-site']==='cross-site'&&req.method!=='GET')return send(403)
    if(req.method==='GET'&&files.has(req.url))return send(200,files.get(req.url),
      req.url==='/'?'text/html':req.url.endsWith('.css')?'text/css':'text/javascript')
    if(req.method!=='POST'||req.url!=='/join'||req.headers.origin!==url)return send(403)
    try{
      const input=await body(req,25000)
      const ticket=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
      const reply=await service.guest(input,ticket)
      send(200,JSON.stringify(reply),'application/json')
    }catch{send(409)}
  })
  listener.listen(port,'127.0.0.1')
  await once(listener,'listening')
  let connector
  const lock=()=>{url='';listener.close();listener.closeAllConnections()}
  if(typeof env.quickConnector==='function'){
    try{
      connector=await env.quickConnector(listener.address().port,lock)
      url=connector.url
    }catch(e){lock();throw e}
  }else url=origin||'http://127.0.0.1:'+listener.address().port
  return {get url(){return url},close(){if(connector)connector.close();else lock()}}
}
