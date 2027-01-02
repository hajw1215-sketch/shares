import {createHash,randomBytes,randomInt,randomUUID,createHmac} from 'node:crypto'
import {readFile,writeFile,rename,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {body} from './accounts.mjs'
import {providers} from './providers.mjs'
import {jobs} from './jobs.mjs'
import {studio} from './studio.mjs'
import {gzipSync} from 'node:zlib'
import {createCafe} from './cafe.mjs'
import {builds as cafePins} from '../projects/cafe/pins.mjs'
import {createDispatch} from './dispatch.mjs'
import {createCheckout} from './checkout.mjs'
import {createReportAgent} from './report-agent.mjs'

// A versioned capability for reviewed, isolated browser projects. A new
// capability (files, OS, etc.) must never inherit this authorization.
const labPolicy='browser-projects-v1'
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
    saved.every(d=>label(d.label)&&validName(d.owner)&&validKey(d.fingerprint)&&(d.inboxKey===undefined||validKey(d.inboxKey))&&validKey(d.binding)&&
      /^[a-f0-9]{16}$/.test(d.id)&&typeof d.ai==='boolean'&&typeof d.operators==='boolean'&&
      [d.auto,d.paused].every(v=>v===undefined||typeof v==='boolean')))
  const rooms=new Map()
  const attempts=[]
  let lastJob=-Infinity
  const log=(who,event,id,result)=>audit.record(who,'browser-'+event,id,result)
  const quick=typeof env.quickConnector==='function'
  const aiOnly=quick||env.SHARES_GUEST_AI_ONLY==='1'
  // Delivery is opt-in on the host and scoped to one existing registration.
  // Only load a pinned build once. Guest input never selects a path or device.
  let inbox
  // Optional one-use local demo for a specific registered device. No cloud or remote commands.
  let trial=env.webAppTrial
  async function webAppState(r,d,data){
    check(!r.native&&r.saved&&current(d)&&!d.paused)
    const standalone=data.standalone===true
    if(standalone!==!!r.webApp){
      r.webApp=standalone
      await log(d.owner,'webapp',d.id,standalone?'standalone':'tab')
    }
    if(standalone&&trial&&trial.id===d.id&&trial.until>now()&&d.auto&&d.ai&&work.display(r)&&
       engine.list.some(p=>p.id==='llama'&&!p.cloud&&!p.image)&&rooms.get(r.slot)===r){
      trial=null
      try{
        const job=await work.action(r,{action:'submit',mode:'draft',provider:'llama',lang:'ko',
          input:'달빛커피의 아이스 라테를 소개하는 짧은 한 문장 광고를 한국어로 작성하세요.'})
        r.sample=job.id
        await log(d.owner,'webapp-test',d.id,'started')
      }catch{await log(d.owner,'webapp-test',d.id,'unavailable')}
    }
    return {ok:true}
  }
  const installer=env.SHARES_INBOX_FORMAT==='setup'
  const recipient=env.SHARES_INBOX_DEVICE
  if(!quick&&recipient&&env.SHARES_INBOX_PACKAGE&&validKey(env.SHARES_INBOX_SHA256)&&
     saved.some(d=>d.id===recipient&&d.ai)){
    const zip=await readFile(env.SHARES_INBOX_PACKAGE)
    check(zip.length<=1048576&&(installer?zip.readUInt16LE(0)===0x5a4d:zip.readUInt32LE(0)===0x04034b50)&&digest(zip)===env.SHARES_INBOX_SHA256)
    inbox=zip
  }
  const canDownload=(r,d)=>!r.native&&!!inbox&&r.saved===true&&r.id===recipient&&d?.ai===true&&
    !d.paused&&record(r.id)===d&&current(d)&&rooms.get(r.slot)===r
  const enabled=!!ai||!!engine.list.length
  const cloud=engine.list.some(p=>p.cloud)
  const work=jobs({engine,now,log,active,device:r=>{
    const d=record(r.id)??r.device
    return !closed&&rooms.get(r.slot)===r&&r.end>now()&&r.last+22000>now()&&current(d)?d:null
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
    if(rooms.get(r.slot)===r)rooms.delete(r.slot)
  }
  const nativeRoom=id=>rooms.get('inbox:'+id)
  const reportDevice=env.SHARES_REPORT_DEVICE&&record(env.SHARES_REPORT_DEVICE)
  function eligible(){
    const d=record(reportDevice.id)
    if(closed||!current(d)||!d.ai||d.paused||d.binding!==reportDevice.binding)return null
    const r=d.inboxKey?nativeRoom(d.id):rooms.get(d.id)
    if(!r?.saved||r.end<=now()||r.last+22000<=now())return {}
    return {connected:r,room:work.display(r)?r:undefined,client:r.native?'windows':r.webApp?'webapp':'browser'}
  }
  const labs=!quick&&[env.SHARES_CAFE,env.SHARES_DISPATCH,env.SHARES_CHECKOUT,env.SHARES_WORKSPACE].includes('1')
  const labEligible=d=>!!(labs&&d&&current(d)&&d.ai&&!d.paused&&!d.inboxKey)
  const trusted=()=>{
    const d=reportDevice&&record(reportDevice.id)
    return !!(!closed&&labEligible(d)&&d.binding===reportDevice.binding&&d.labAccess===labPolicy)
  }
  const eligibleForLab=(r,d)=>!!(r.saved&&!r.native&&current(d)&&rooms.get(r.slot)===r&&
    (d.labAccess===labPolicy||(reportDevice&&d.id===reportDevice.id&&labEligible(d)&&eligible()?.connected===r)))
  const scope=!quick&&reportDevice?{dir,device:reportDevice,audit,now,eligible,trusted}:null
  const reports=scope?await createReportAgent(scope):null
  // The host may supply an in-process repair model without exposing it to chat.
  const labEngine=typeof env.projectEngine?.prepare==='function'?env.projectEngine:engine
  const workspaceAllowed=()=>trusted()&&record(reportDevice.id).workspacePolicy==='isolated-ts-v1'
  const workspace=scope&&env.SHARES_WORKSPACE==='1'?await (await import('../tools/workspace/host.mjs')).workspace({
    ...scope,engine:labEngine,allowed:workspaceAllowed
  }):null
  const frame=workspace&&env.SHARES_FRAME==='1'?await (await import('../tools/kiosk/loop.mjs')).frameLoop({
    ...scope,engine:labEngine,allowed:workspaceAllowed
  }):null
  const checkout=scope&&env.SHARES_CHECKOUT==='1'?await createCheckout({...scope,engine:labEngine,automatic:()=>record(reportDevice.id)?.auto===true}):null
  const dispatch=scope&&env.SHARES_DISPATCH==='1'?await createDispatch({...scope,engine:labEngine,
    approval:()=>record(reportDevice.id)?.dispatchScope,
    async saveApproval(value){
      const d=record(reportDevice.id)
      check(d&&eligible()?.connected&&!writing&&!trusted())
      await persist(saved.map(v=>v===d?{...v,dispatchScope:value}:v))
    }
  }):null
  const cafe=scope&&env.SHARES_CAFE==='1'?await createCafe({...scope,engine:labEngine,
    approval:()=>record(reportDevice.id)?.cafeScope,
    async saveApproval(value){
      const d=record(reportDevice.id)
      check(d&&eligible()?.connected&&!writing&&!trusted())
      await persist(saved.map(v=>v===d?{...v,cafeScope:value}:v))
    }
  }):null
  function disconnect(id){
    drop(rooms.get(id));drop(nativeRoom(id))
  }
  function pending(r,d){
    const s=r?.setup
    return installer&&s&&s.end>now()&&r.last+22000>now()&&r.end>now()&&canDownload(r,d)&&!d.inboxKey?s:undefined
  }
  function allowed(d,user) {
    return current(d)&&(user.role==='admin'&&user.name===d.owner || user.role==='operator'&&d.operators)
  }
  async function sweep(){
    work.refresh()
    for(const r of [...rooms.values()]){
      const d=r.saved?record(r.id):r.device
      if(r.setup&&!pending(r,d))delete r.setup
      const c=r.call
      if(r.end<=now()||r.last+22000<=now()||(r.saved&&!current(d))||
         (r.device&&(!current(d)||!await r.valid()))||(r.invite&&(r.invite.end<=now()||!await r.invite.valid()))) {
        if(rooms.get(r.slot)===r)drop(r)
        continue
      }
      if(c&&(c.end<=now()||c.last+14000<=now()||!allowed(d,c)||!await c.valid())&&c===r.call)stop(r,'expired')
    }
  }
  const timer=setInterval(()=>void sweep().catch(()=>{}),2000)
  timer.unref()
  function make(id=randomBytes(8).toString('hex'),native=false){
    const slot=native?'inbox:'+id:id
    check(rooms.size<40&&!rooms.has(slot))
    const ticket=key()
    const r={id,slot,native,hash:digest(ticket),end:now()+300000,last:now(),armed:0,used:-Infinity}
    rooms.set(slot,r)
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
      return {quick,aiOnly,model:ai?.model,enabled,cloud,providers:engine.list,jobs:admin?work.admin(user.name):[],devices:devices.filter(d=>admin||allowed(d,user)).map(d=>{
        const r=rooms.get(d.id),app=nativeRoom(d.id),target=d.inboxKey?app:r
        return {webApp:!!r?.webApp,inboxInstalled:!!d.inboxKey,inboxOnline:!!app,browserOnline:!!r,
          grant:admin&&user.name===d.owner&&target?work.display(target):undefined,id:d.id,label:d.label,owner:d.owner,operators:d.operators,ai:d.ai,cloud:d.cloud===true,online:!!(app||r),
          registered:!!record(d.id),auto:d.auto===true,paused:d.paused===true,can:!!allowed(d,user),busy:!!r?.call,armed:r?.armed>now()}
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
    if(action==='unlinkInbox'){
      check(admin&&d.inboxKey&&d.owner===user.name&&current(d)&&!writing)
      await log(d.owner,'inbox-unlink',id,'requested')
      check(await valid()&&record(id)===d)
      await persist(saved.map(x=>x===d?{...x,inboxKey:undefined}:x))
      drop(nativeRoom(id))
      return {ok:true}
    }
    if(action==='remove'||action==='permissions'){
      check(admin&&record(id)&&!writing)
      await log(user.name,action,id,'requested')
      check(await valid()&&record(id)===d)
      if(action==='remove'){
        await persist(saved.filter(x=>x!==d));disconnect(id)
      } else {
        check(user.name===d.owner&&current(d)&&typeof data.operators==='boolean'&&typeof data.ai==='boolean')
        await persist(saved.map(x=>x===d?{...x,operators:data.operators,ai:enabled&&data.ai,labAccess:enabled&&data.ai?x.labAccess:undefined,workspacePolicy:enabled&&data.ai?x.workspacePolicy:undefined,cafeScope:enabled&&data.ai?x.cafeScope:undefined,dispatchScope:enabled&&data.ai?x.dispatchScope:undefined,cloud:cloud&&data.ai&&data.cloud===true}:x))
        r=rooms.get(id)
        if(r?.call?.role==='operator'&&!data.operators)stop(r,'revoked')
        if(!data.ai){r?.job?.abort();if(r)delete r.setup}
        work.refresh()
      }
      return {ok:true}
    }
    if(action==='reconnect'||action==='revoke'&&record(id)){
      const pause=action==='revoke'
      check(!quick&&admin&&record(id)&&!writing&&current(d)&&(pause||d.owner===user.name))
      await log(user.name,pause?'pause':'reconnect',id,'requested')
      check(await valid()&&record(id)===d&&current(d))
      await persist(saved.map(v=>v===d?{...v,paused:pause}:v))
      if(pause)disconnect(id)
      return {ok:true}
    }
    if(action==='revoke'&&admin&&r){drop(r);await log(user.name,'disconnect',id,'ok');return {ok:true}}
    if(action==='dispatch'&&d.inboxKey)r=nativeRoom(id)
    check(r&&allowed(d,user))
    if(action==='dispatch'){
      check(admin&&user.name===d.owner)
      return work.dispatch(r,data,valid)
    }
    if(action==='request'){
      check(!aiOnly)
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
    if(installer&&action==='setupStart'){
      const r=rooms.get(recipient),d=record(recipient),s=pending(r,d)
      check(s&&!s.wait&&s.ref===data.ref)
      const wait=key()
      s.wait=digest(wait);s.end=now()+180000
      s.tag=randomBytes(4).toString('hex').toUpperCase()
      s.startup=data.startup===true
      await log(d.owner,'inbox-setup',d.id,'awaiting-confirmation')
      check(pending(r,d)===s)
      return {wait,tag:s.tag,label:d.label,owner:d.owner}
    }
    check(validKey(ticket))
    const hash=digest(ticket)
    if(installer&&action==='setupPoll'){
      const r=rooms.get(recipient),d=record(recipient),s=pending(r,d)
      check(s&&s.wait===hash&&!s.used)
      if(!s.approved)return {pending:true}
      s.used=true
      await log(d.owner,'inbox-link',d.id,'approved')
      check(pending(r,d)===s&&record(d.id)===d&&!closed)
      const credential=key()
      await persist(saved.map(x=>x===d?{...x,inboxKey:digest(credential),labAccess:undefined,workspacePolicy:undefined,cafeScope:undefined,dispatchScope:undefined}:x))
      delete r.setup
      return {credential}
    }
    if(action==='resume'||action==='standby'){
      check(!quick)
      const d=saved.find(v=>v.fingerprint===hash||v.inboxKey===hash)
      check(current(d))
      const native=d.inboxKey===hash
      if(!native&&(action==='standby'||data.automatic===true)&&!d.auto)return {state:'manual'}
      if(d.paused)return {state:'paused'}
      if(native?nativeRoom(d.id):rooms.has(d.id))return {state:'busy'}
      if(action==='standby')return {state:'ready'}
      const fresh=make(d.id,native)
      fresh.r.saved=true
      fresh.r.end=now()+8*3600000
      if(native)await log(d.owner,'inbox-online',d.id,'connected')
      return {ticket:fresh.ticket,auto:native||!!d.auto}
    }
    const r=[...rooms.values()].find(v=>v.hash===hash)
    check(r)
    r.last=now()
    const d=record(r.id)??r.device
    if(action==='leave'){drop(r);return {ok:true}}
    if(r.native){
      check(d?.inboxKey&&current(d))
      if(action==='forget'){
        await persist(saved.map(x=>x===d?{...x,inboxKey:undefined}:x))
        drop(r);await log(d.owner,'inbox-unlink',d.id,'ok');return {ok:true}
      }
      check(['status','display','result','shown','reportDecision'].includes(action))
    }
    if(action==='labAccess'){
      check(Object.keys(data).length===3&&data.policy===labPolicy&&typeof data.enable==='boolean'&&!writing)
      check(eligibleForLab(r,d)&&data.enable!==(d.labAccess===labPolicy))
      // Replace any earlier per-project grants. Switching off must not
      // unexpectedly restore a narrower automatic grant.
      await persist(saved.map(x=>x===d?{...x,labAccess:data.enable?labPolicy:undefined,workspacePolicy:undefined,
        dispatchScope:undefined,cafeScope:undefined}:x))
      if(!data.enable&&reportDevice?.id===r.id)await Promise.all([frame?.revoke(),workspace?.revoke(),cafe?.revokeAccess(),dispatch?.revokeAccess(),checkout?.revokeAccess()])
      await log(d.owner,'lab-access',d.id,data.enable?'enabled':'revoked')
      return {ok:true,enabled:record(r.id)?.labAccess===labPolicy}
    }
    if(action==='frame'){
      check(frame&&workspaceAllowed()&&eligible()?.connected===r&&r.saved&&!r.native&&r.frame25)
      return frame.handle(r,data)
    }
    if(action==='workspaceAccess'||action==='workspace'){
      check(workspace&&trusted()&&eligible()?.connected===r&&r.saved&&!r.native&&r.workspace24)
      if(action==='workspace')return workspace.handle(r,data)
      check(!writing&&Object.keys(data).length===3&&data.policy==='isolated-ts-v1'&&typeof data.enable==='boolean')
      await persist(saved.map(x=>x===d?{...x,workspacePolicy:data.enable?data.policy:undefined}:x))
      if(!data.enable)await Promise.all([workspace.revoke(),frame?.revoke()])
      await log(d.owner,'workspace-access',d.id,data.enable?'enabled':'revoked')
      return workspace.view(r)
    }
    if(action==='cafe'){
      check(cafe&&r.saved&&!r.native&&current(d)&&d.ai&&!d.paused)
      return cafe.handle(r,data)
    }
    if(action==='dispatch'){
      check(dispatch&&r.saved&&!r.native&&current(d)&&d.ai&&!d.paused)
      return dispatch.handle(r,data)
    }
    if(action==='checkout'){
      check(checkout&&r.saved&&!r.native&&current(d)&&d.ai&&!d.paused)
      return checkout.handle(r,data)
    }
    if(action==='reportDecision'){
      check(reports&&r.saved&&current(d)&&d.ai&&work.display(r)&&Object.keys(data).length===3)
      return reports.handle(r,data)
    }
    if(action==='webApp')return webAppState(r,d,data)
    if(action==='sampleRendered'){
      check(r.webApp&&r.sample&&r.sample===data.id&&r.sampleFetched&&d?.ai&&work.display(r))
      const job=work.status(r)?.jobs.find(j=>j.id===r.sample)
      check(job?.state==='done')
      if(!r.sampleShown){
        r.sampleShown=true
        await log(d.owner,'webapp-test',d.id,'shown')
      }
      return {ok:true}
    }
    if(action==='automatic'){
      check(!quick&&r.saved&&current(d)&&typeof data.enable==='boolean'&&!writing)
      await log(d.owner,'automatic',r.id,data.enable?'enabled':'disabled')
      check(record(r.id)===d&&rooms.get(r.slot)===r&&current(d))
      await persist(saved.map(v=>v===d?{...v,auto:data.enable}:v))
      return {ok:true}
    }
    if(action==='forget'&&r.saved&&d){
      await persist(saved.filter(v=>v!==d));disconnect(d.id);await log(d.owner,'forget',d.id,'ok');return {ok:true}
    }
    if(action==='accept'){
      const inv=r.invite
      check(inv&&!r.approving&&inv.end>now()&&inv.ai===data.ai&&inv.save===data.save)
      if(data.labPolicy!==undefined)check(labs&&inv.save&&inv.ai&&data.labPolicy===labPolicy)
      r.approving=true
      const device={id:r.id,label:inv.label,owner:inv.owner,binding:inv.binding,ai:inv.ai,operators:false}
      await log(inv.owner,'accept',r.id,inv.save?'registered':'once')
      check(await inv.valid()&&current(device)&&inv.end>now()&&rooms.get(r.slot)===r)
      let credential
      if(inv.save){
        device.auto=data.automatic===true
        if(data.labPolicy===labPolicy){
          await log(inv.owner,'lab-access',r.id,'registration')
          check(await inv.valid()&&current(device)&&rooms.get(r.slot)===r&&inv.end>now())
          device.labAccess=labPolicy
        }
        credential=key()
        await persist([...saved,{...device,fingerprint:digest(credential)}])
        r.saved=true
      } else {r.device=device;r.valid=inv.valid}
      r.end=now()+(inv.save?8*3600000:600000)
      delete r.invite
      return {credential}
    }
    if(installer&&action==='setupDecision'){
      const s=pending(r,d)
      check(s?.wait&&s.ref===data.ref&&s.tag===data.tag&&!s.approved)
      if(data.approve===true){s.approved=true;s.end=now()+30000}
      else delete r.setup
      return {ok:true}
    }
    if(action==='downloadInbox'){
      check(canDownload(r,d))
      await log(d.owner,'inbox',d.id,'requested')
      check(!closed&&canDownload(r,d))
      if(installer){
        check(!d.inboxKey&&!r.setup?.approved)
        r.setup={ref:randomBytes(16).toString('hex'),end:now()+900000}
        return {installer:inbox,ref:r.setup.ref}
      }
      return inbox
    }
    const c=r.call
    if(action==='status'){
      // Diagnostic only. Never use client capabilities to grant access.
      if(frame&&data.boarding===true&&data.frame25===true&&r.saved&&!r.native)r.boarding=true
      if(frame&&data.frame25===true&&r.saved&&!r.native)r.frame25=true
      if(workspace&&r.saved&&!r.native&&['ready','starting','waiting'].includes(data.workspaceRunner))r.runner=data.workspaceRunner
      if(workspace&&r.saved&&!r.native&&['ready','pending','offline','blocked','busy'].includes(data.workspaceHealth))r.health=data.workspaceHealth
      if(workspace&&data.workspaceLab===true&&r.saved&&!r.native){r.lab=true;r.flow=data.workspaceFlow===1}
      if(workspace&&typeof data.workspaceReact==='string'&&/^[a-f0-9]{64}$/.test(data.workspaceReact)&&r.saved&&!r.native)r.react=data.workspaceReact
      if(workspace&&data.workspaceCanvas===true&&r.saved&&!r.native)r.canvas=true
      if(workspace&&data.workspaceCharts===true&&r.saved&&!r.native)r.charts=true
      if(workspace&&data.workspace24===true&&r.saved&&!r.native)r.workspace24=true
      if(cafe&&r.saved&&!r.native&&[2,3].includes(data.cafeFrames))r.cafeFrames=data.cafeFrames
      const inv=r.invite,s=pending(r,d)
      const setup=s?.wait?{ref:s.ref,tag:s.tag,startup:s.startup,approved:!!s.approved}:undefined
      const status=canDownload(r,d)&&installer?{installed:!!d.inboxKey,online:!!nativeRoom(r.id),setup}:undefined
      const lab=eligibleForLab(r,d)?{policy:labPolicy,enabled:d.labAccess===labPolicy}:undefined
      return {quick,aiOnly,lab,frame:frame?.view(r),workspace:workspace&&trusted()?workspace.view(r):undefined,cafe:await cafe?.snapshot(r),dispatch:await dispatch?.snapshot(r),checkout:await checkout?.snapshot(r),report:reports?.view(r),reportStatus:reports?.status(r),sample:r.webApp&&d?.ai&&work.display(r)?r.sample:undefined,desktop:status,inbox:canDownload(r,d)&&!d.inboxKey?env.SHARES_INBOX_SHA256:undefined,invite:inv?{owner:inv.owner,label:inv.label,ai:inv.ai,save:inv.save,...(labs&&inv.save&&inv.ai?{labPolicy}:{})}:undefined,
        device:d?{label:d.label,owner:d.owner,registered:!!r.saved,auto:d.auto===true,model:d.ai?ai?.model:undefined}:undefined,
        work:d?.ai?work.status(r):undefined,
        remaining:r.end-now(),armed:Math.max(0,r.armed-now()),
        call:c?.ready?{id:c.id,name:c.name,auto:r.armed>now()&&c.role==='admin'&&c.name===d.owner,
          accepted:!!c.accepted,offer:c.offer,config:c.offer&&!c.answer?ice():undefined}:undefined}
    }
    check(d&&current(d))
    if(action==='result'&&r.sample&&r.sample===data.id){
      const output=await work.action(r,data)
      r.sampleFetched=true
      return output
    }
    if(['display','shown','submit','result','receive','send','cancel','delete'].includes(action))return work.action(r,data)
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
      check(!aiOnly&&r.saved&&!c)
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
  return {guest,controller,loads:workspace?.loads,close(){closed=true;frame?.close();workspace?.close();cafe?.close();dispatch?.close();checkout?.close();reports?.close();clearInterval(timer);for(const r of rooms.values())drop(r)}}
}

// The field listener never serves console APIs. Only a separately configured
// HTTPS proxy may publish it. The admin console remains on loopback.
export async function portal(service,env={},port=0){
  const origin=env.SHARES_JOIN_ORIGIN
  if(origin)check(new URL(origin).origin===origin&&origin.startsWith('https://'))
  const files=new Map()
  for(const name of ['join.html','join.js','cafe.js','cafe-worker.js','dispatch.js','dispatch-worker.js','checkout.js','checkout-worker.js','report.js','workbench.js','hostPoster.js','paint.js','poster.js','quality.js','desk.css','shares.webmanifest','shares-worker.js','shares-192.png','shares-512.png']){
    const path=name==='join.html'?'/':'/'+name
    files.set(path,await readFile(new URL('../docs/'+name,import.meta.url)))
  }
  if(env.SHARES_WORKSPACE==='1'){
    for(const name of ['workspace.js','react-lab.js','poster-studio/art.js'])files.set('/'+name,await readFile(new URL('../docs/'+name,import.meta.url)))
    files.set('/',Buffer.from(files.get('/').toString().replace('<script src="/join.js">','<script src="/poster-studio/art.js"></script><script src="/workspace.js"></script><script src="/join.js">')))
    const bundle=await import('../tools/workspace/bundle.mjs')
    files.set('/workspace-worker.js',Buffer.from(await bundle.worker()))
    const app=await bundle.orbit()
    files.set('/orbit.js',app.js)
    files.set('/orbit.css',app.css)
    files.set('/',Buffer.from(files.get('/').toString().replace('</head>','<link rel="stylesheet" href="/orbit.css"></head>')
      .replace('<script src="/workspace.js">','<script src="/orbit.js"></script><script src="/react-lab.js"></script><script src="/workspace.js">')))
  }
  const hashes=k=>cafePins.map(v=>"'sha256-"+v[k]+"'").join(' ')
  if(env.SHARES_WORKSPACE==='1'&&env.SHARES_FRAME==='1'){
    for(const name of ['boarding.js','frame.js','frame-worker.js'])files.set('/'+name,await readFile(new URL('../docs/'+name,import.meta.url)))
    files.set('/',Buffer.from(files.get('/').toString().replace('<script src="/join.js">','<script src="/boarding.js"></script><script src="/frame.js"></script><script src="/join.js">')))
  }
  // Hash the served field UI, excluding host state. A connected receiver
  // can discover a new version after a supervised restart.
  if(env.SHARES_FRAME==='1'&&env.SHARES_WORKSPACE==='1'){
    const release=digest(Buffer.concat([...files.values()]))
    files.set('/ui-version.txt',Buffer.from(release))
    files.set('/',Buffer.from(files.get('/').toString().replace('<head>','<head><meta name="shares-ui" content="'+release+'">')))
  }
  const ui=files.has('/ui-version.txt')?{
    version:files.get('/ui-version.txt').toString(),
    integrity:Object.fromEntries(['/','/join.js','/workspace.js','/workspace-worker.js'].map(path=>
      [path,'sha256-'+createHash('sha256').update(files.get(path)).digest('base64')]))
  }:undefined
  function withRelease(state){
    return ui&&state?.device?.registered&&state.workspace?{...state,ui}:state
  }
  const basePolicy="default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
  const cafePolicy=basePolicy+"; script-src 'self' "+hashes('script')+"; style-src 'self' "+hashes('style')
  const compiler=(env.SHARES_CAFE==='1'||env.SHARES_WORKSPACE==='1')?gzipSync(await readFile(new URL('../node_modules/typescript/lib/typescript.js',import.meta.url)),{level:5}):null
  // One authenticated stream per ticket, only on the guest listener. End it
  // periodically so a disconnected proxy cannot maintain a session indefinitely.
  const feeds=new Set()
  async function watch(res,ticket,waiting){
    check(validKey(ticket)&&!feeds.has(ticket)&&feeds.size<48)
    feeds.add(ticket)
    const until=Date.now()+300000
    let timer,previous,beat=0
    const cleanup=()=>{clearTimeout(timer);feeds.delete(ticket)}
    res.once('close',cleanup)
    async function next(){
      if(res.destroyed||res.writableEnded)return
      try{
        const state=withRelease(await service.guest({action:waiting?'standby':'status'},ticket))
        check(waiting||state.device?.registered)
        if(res.destroyed)return
        if(!res.headersSent)res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8',
          'Cache-Control':'no-store, no-transform','X-Content-Type-Options':'nosniff','X-Accel-Buffering':'no'})
        const signature=JSON.stringify({...state,remaining:undefined})
        if(signature!==previous||Date.now()-beat>=7500){
          if(res.writableNeedDrain)return res.end()
          res.write(JSON.stringify(state)+'\n')
          previous=signature;beat=Date.now()
        }
        if(Date.now()>=until||waiting&&['ready','manual'].includes(state.state))return res.end()
        timer=setTimeout(next,1600)
      }catch{
        if(!res.headersSent)res.writeHead(409)
        res.end()
      }
    }
    await next()
  }
  let url
  const listener=createServer(async(req,res)=>{
    const send=(status,content='',type='text/plain')=>{
      res.writeHead(status,{'Content-Type':type==='image/png'?type:type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Permissions-Policy':'microphone=(), camera=(), display-capture=(self)',
        'Content-Security-Policy':['/checkout-worker.js','/dispatch-worker.js','/frame-worker.js'].includes(req.url)?
          "default-src 'none'; script-src 'wasm-unsafe-eval'; connect-src 'none'":
          req.url==='/workspace-worker.js'?"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'":
          req.url==='/cafe-worker.js'?"default-src 'none'; script-src 'self'; connect-src 'none'":
          compiler&&req.url==='/'?cafePolicy:basePolicy,
        'Referrer-Policy':'no-referrer'})
      res.end(content)
    }
    if(!url||req.headers.host!==new URL(url).host||req.headers['sec-fetch-site']==='cross-site'&&req.method!=='GET')return send(403)
    if(service.loads&&req.method==='GET'){
      const key=new Map([['/','shell'],['/ui-version.txt','version'],['/workspace-worker.js','worker'],['/cafe-typescript.js','compiler']]).get(req.url)
      if(key)service.loads[key]++
    }
    if(compiler&&req.method==='GET'&&req.url==='/cafe-typescript.js'){
      res.writeHead(200,{'Content-Type':'text/javascript','Content-Encoding':'gzip','Cache-Control':'private, max-age=3600',
        'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'})
      return res.end(compiler)
    }
    if(req.method==='GET'&&files.has(req.url))return send(200,files.get(req.url),
      req.url==='/'?'text/html':req.url.endsWith('.txt')?'text/plain':req.url.endsWith('.webmanifest')?'application/manifest+json':req.url.endsWith('.png')?'image/png':req.url.endsWith('.css')?'text/css':'text/javascript')
    if(req.method!=='POST'||req.url!=='/join'||req.headers.origin!==url)return send(403)
    try{
      const input=await body(req,25000)
      const ticket=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
      if(input.action==='watch')return await watch(res,ticket,input.waiting===true)
      const reply=await service.guest(input,ticket)
      if(input.action==='downloadInbox'&&Buffer.isBuffer(reply?.installer)){
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':reply.installer.length,
          'Content-Disposition':'attachment; filename="ShareS-Inbox-Setup-'+reply.ref+'.exe"',
          'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
        return res.end(reply.installer)
      }
      if(input.action==='downloadInbox'&&Buffer.isBuffer(reply)){
        res.writeHead(200,{'Content-Type':'application/zip','Content-Length':reply.length,
          'Content-Disposition':'attachment; filename="ShareS-Inbox-1.9.0.zip"',
          'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
        return res.end(reply)
      }
      send(200,JSON.stringify(input.action==='status'?withRelease(reply):reply),'application/json')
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
