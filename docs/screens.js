// One receiving transceiver per screen. A demo stream contains only this canvas.
function screenWall({$,t,demo,center,access,label,element}) {
  const wall=$('screens'),grid=$('screenGrid')
  const enabled=demo || center && location.hostname==='127.0.0.1'
  const slots=new Map(),grants=new Set()
  let devices=[],info=[],offline=false,loading=false,checked=0,broken=false
  const api=data=>access.api('/screens',data)
  const show=(el,yes)=>{el.hidden=!yes}
  const create=(tag,cls)=>element(tag,'',cls)
  function wireButton(fn) {
    const b=create('button','')
    b.type='button'
    b.onclick=()=>void fn()
    return b
  }
  const connection=()=>new RTCPeerConnection({iceServers:[]})
  const seconds=s=>Math.max(0,Math.ceil((s.until-Date.now())/1000))
  function release(s,reason='',notify=true) {
    const x=s.call
    s.call=null
    s.note=reason
    if (x) {
      clearInterval(x.draw)
      clearInterval(x.timer)
      clearInterval(x.stats)
      x.untune?.()
      s.metrics.hidden=true
      s.metrics.textContent=''
      s.report.hidden=true
      x.host?.close()
      x.pc?.close()
      x.stream?.getTracks().forEach(track=>track.stop())
      s.video.srcObject=null
      s.video.remove()
      x.canvas?.remove()
      if (notify && x.session) void api({action:'stop',id:s.id,session:x.session}).catch(()=>{})
    }
    if (s.big) enlarge(s,false)
    update(s)
  }
  function enlarge(s,on) {
    s.big=on
    if (on) {
      $('screenZoomTitle').textContent=label(s.id)
      $('zoomStats').textContent=s.metrics.textContent
      $('screenZoomBody').append(s.media)
      $('screenZoom').showModal()
    } else {
      s.frame.prepend(s.media)
      $('screenZoom').close()
    }
  }
  $('screenZoomClose').onclick=()=>$('screenZoom').close()
  $('screenZoom').onclose=()=>{for(const s of slots.values()) if(s.big) enlarge(s,false)}
  function monitor(s,x) {
    const points=[]
    let prev,reading=false
    const sample=async()=>{
      if(reading || s.call!==x)return
      reading=true
      try {
        const data=videoSample(await x.pc.getStats(),prev)
        if(!data || s.call!==x)return
        prev=data.base
        if(!data.value)return
        const row=data.value
        points.push(row)
        if(points.length>300)points.shift()
        const {width,height,ms,fps,kbps,loss}=row
        s.metrics.textContent=[width?width+'×'+height:'',fps+' fps',kbps+' kbps',
          ms===null?'':'RTT '+ms+' ms',loss===null?'':t('Loss ','손실 ')+loss+'%'].filter(Boolean).join('  ·  ')
        s.metrics.hidden=false
        s.report.hidden=false
        if(s.big)$('zoomStats').textContent=s.metrics.textContent
      } catch { /* Statistics are optional in older browsers. */ }
      finally {reading=false}
    }
    s.report.onclick=()=>{
      if(s.call!==x)return
      const body={version:'1.6.0',mode:demo?'synthetic':'paired',samples:points}
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:'application/json'}))
      link.download='ShareS-'+body.mode+'-quality.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),5000)
    }
    x.stats=setInterval(sample,2000)
    void sample()
  }
  function receiver(s,x) {
    const pc=x.pc=connection()
    pc.addTransceiver('video',{direction:'recvonly'})
    pc.ontrack=e=>{
      if (s.call!==x || e.track.kind!=='video') return
      if('jitterBufferTarget' in e.receiver)try{e.receiver.jitterBufferTarget=30}catch{}
      s.video.srcObject=new MediaStream([e.track])
      s.media.append(s.video)
      e.track.onended=()=>{if(s.call===x) release(s,'closed')}
      s.video.onplaying=()=>{if(s.call===x){x.state='live';if(!x.stats)monitor(s,x);update(s)}}
      void s.video.play().catch(()=>{if(s.call===x)release(s,'failed')})
    }
    pc.onconnectionstatechange=()=>{
      if (s.call===x && ['failed','disconnected'].includes(pc.connectionState)) release(s,'failed')
    }
    return pc
  }
  function gather(pc) {
    if (pc.iceGatheringState==='complete') return Promise.resolve()
    return new Promise(resolve=>{
      const stop=setTimeout(resolve,4200)
      pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(stop);resolve()}}
    })
  }
  async function step(s,x,start=false) {
    if (s.call!==x || x.busy) return
    x.busy=true
    try {
      const response=await api(start?{action:'start',id:s.id,offer:x.pc.localDescription.sdp}:
        {action:'poll',id:s.id,session:x.session,detail:!!s.big})
      const {state,session,answer,remaining}=response
      if (s.call!==x) {
        if (session && start) void api({action:'stop',id:s.id,session}).catch(()=>{})
        return
      }
      if (!['pending','sharing'].includes(state)) return release(s,state,false)
      x.last=Date.now()
      x.session=session
      x.until=x.last+remaining
      if (state==='pending') x.state='pending'
      if (answer) {
        x.state='connecting'
        x.started=Date.now()
        await x.pc.setRemoteDescription({type:'answer',sdp:answer})
      }
      update(s)
    } catch { if (s.call===x) release(s,'failed') }
    finally {x.busy=false}
  }
  async function request(s) {
    if (!s.can || s.call) return
    if ([...slots.values()].filter(v=>v.call).length>=4) {s.note='limit';update(s);return}
    const x=s.call={state:demo?'pending':'starting',until:Date.now()+90000,last:Date.now()}
    s.note=''
    update(s)
    if (demo) return
    try {
      const pc=receiver(s,x)
      await pc.setLocalDescription(await pc.createOffer())
      await gather(pc)
      await step(s,x,true)
      if (s.call===x) x.timer=setInterval(()=>step(s,x),2200)
    } catch { if(s.call===x)release(s,'failed') }
  }

  async function simulate(s) {
    const x=s.call
    if (!demo || x?.state!=='pending') return
    x.state='connecting'
    x.started=Date.now()
    x.until=x.started+600000
    update(s)
    try {
      const canvas=x.canvas=document.createElement('canvas')
      canvas.width=800;canvas.height=450
      const ctx=canvas.getContext('2d'),shop=s.id==='01'
      const ink=shop?'#67f2cc':'#bcb1ff'
      function draw() {
        const f=(Date.now()-x.started)/1000
        ctx.fillStyle=shop?'#073c3a':'#292347'
        ctx.fillRect(0,0,800,450)
        const text=(msg,left,top,size,color='#ffffff')=>{
          ctx.fillStyle=color;ctx.font='600 '+size+'px Segoe UI, sans-serif';ctx.fillText(msg,left,top)
        }
        text(shop?'NORTH  /  CHECKOUT':'STUDIO  /  QUEUE',40,61,24,ink)
        text(new Date().toTimeString().slice(0,8),622,61,28)
        text(shop?'Order  #'+(180+Math.floor(f/9)):'Print queue',41,146,38)
        text(shop?'$12.50':Math.floor(f%9/9*100)+'%',36,269,102)
        for(let i=0;i<26;i++){
          ctx.fillStyle=i/26<f%9/9?ink:'#ffffff28'
          ctx.fillRect(44+27.4*i,325,22,25)
        }
        text(shop?'Payment terminal':'Receipt printer',42,411,26,ink)
        text('SAMPLE',638,411,25,ink)
      }
      draw()
      x.draw=setInterval(draw,200)
      x.stream=canvas.captureStream(5)
      const pc=receiver(s,x),host=x.host=connection()
      await pc.setLocalDescription(await pc.createOffer())
      await gather(pc)
      if(s.call!==x)return
      await host.setRemoteDescription(pc.localDescription)
      const sender=host.addTrack(x.stream.getVideoTracks()[0],x.stream)
      await host.setLocalDescription(await host.createAnswer())
      if(s.call!==x)return
      x.untune=tuneVideo(host,sender,()=>s.big)
      await gather(host)
      if(s.call===x)await pc.setRemoteDescription(host.localDescription)
    } catch {if(s.call===x)release(s,'failed')}
  }
  function card(id) {
    const s={id,frame:create('article','screenTile'),media:create('div','screenMedia'),video:create('video',''),
      badge:create('span','screenBadge'),title:create('b',''),desc:create('small',''),body:create('div','screenBody')}
    s.video.autoplay=true;s.video.muted=true;s.video.playsInline=true
    s.video.disablePictureInPicture=true
    s.start=wireButton(()=>request(s))
    s.start.className='primary'
    s.stop=wireButton(()=>release(s,'closed'))
    s.approve=wireButton(()=>simulate(s))
    s.approve.className='primary'
    s.decline=wireButton(()=>release(s,'denied'))
    s.zoom=wireButton(()=>enlarge(s,true))
    s.grant=wireButton(async()=>{
      const allow=!s.allowed
      s.grant.disabled=true
      try {
        if (demo) {
          if (allow) grants.add(id)
          else grants.delete(id)
        } else {
          await api({action:'operators',id,allow})
          await refresh()
        }
      } catch {s.note='failed'}
      finally {s.grant.disabled=false;update(s)}
    })
    s.revoke=wireButton(async()=>{
      try {await api({action:'revoke',id});await refresh()}
      catch {s.note='failed';update(s)}
    })
    const buttons=create('div','screenActions')
    buttons.append(s.start,s.approve,s.decline,s.zoom,s.stop,s.revoke)
    const icon=create('span','monitorGlyph')
    s.media.append(icon,s.badge)
    s.metrics=create('small','qualityStats')
    s.report=wireButton(()=>{})
    s.metrics.hidden=s.report.hidden=true
    s.body.append(s.title,s.desc,s.metrics,buttons,s.report,s.grant)
    s.frame.append(s.media,s.body)
    grid.append(s.frame)
    slots.set(id,s)
    return s
  }
  function update(s) {
    const d=devices.find(row=>row.id===s.id)
    const i=info.find(r=>r.id===s.id)
    const x=s.call
    const admin=access.admin(),viewer=access.readOnly()
    s.allowed=demo?grants.has(s.id):!!i?.operators
    const allowed=!viewer && (admin || s.allowed)
    const reason=!allowed?'restricted':offline||!d||d.state==='offline'?'offline':demo?'ready':broken?'failed':
      !i?'checking':!i.paired?'pair':!i.online?'network':!i.ready?'absent':i.busy && !x?'busy':'ready'
    s.can=reason==='ready'
    if (x && (!allowed || reason==='offline' || x.admin!==undefined && x.admin!==admin)) return release(s,'closed')
    if (x) x.admin=admin
    const msg={
      checking:t('Checking pair…','페어 확인 중'),pair:t('Pair with Tailscale IPv4','Tailscale IPv4 페어링 필요'),
      ready:t('Ready to request','요청 가능'),offline:t('Offline','오프라인'),restricted:t('Permission required','권한 필요'),
      network:t('Check Tailscale on both PCs','양쪽 Tailscale 확인 필요'),absent:t('Open approval on site','현장 승인 탭 필요'),
      busy:t('Another active request','다른 세션 사용 중'),starting:t('Preparing…','준비 중'),
      pending:t('Awaiting approval','현장 승인 대기'),connecting:t('Connecting…','연결 중'),
      live:demo?t('Sample · WebRTC','예시 · WebRTC'):t('Live · WebRTC','실시간 · WebRTC'),
      closed:t('Session ended','세션 종료'),denied:t('Declined or stopped','거절 또는 공유 중지'),
      failed:t('Check browser and network','브라우저와 네트워크 확인'),limit:t('Four screens in use','화면 4개 사용 중')
    }
    const live=x?.state==='live',pending=demo && x?.state==='pending'
    s.title.textContent=label(s.id)
    s.badge.textContent=msg[x?.state??(s.note||reason)]??msg.closed
    s.media.classList.toggle('streaming',live)
    s.desc.textContent=x?(t('View only','보기 전용')+'  ·  '+Math.floor(seconds(x)/60)+':'+String(seconds(x)%60).padStart(2,'0')):
      demo?t('Simulated PC','모의 PC'):i?.paired?'Tailscale  /  '+msg[reason]:msg[reason]
    s.report.textContent=t('Save quality report','품질 보고서 저장')
    s.start.textContent=t('Request view','화면 요청')
    s.stop.textContent=live?t('Stop','종료'):t('Cancel','취소')
    s.zoom.textContent=t('Enlarge','확대')
    s.approve.textContent=t('Simulate approval','승인 재현')
    s.decline.textContent=t('Decline','거절')
    s.revoke.textContent=t('End session','세션 중지')
    s.grant.textContent=s.allowed?t('Revoke operator access','운영자 권한 회수'):t('Allow operators to request','운영자 요청 허용')
    show(s.start,!x && reason!=='busy')
    s.start.disabled=!s.can
    show(s.revoke,admin && !x && reason==='busy')
    show(s.stop,!!x && !pending)
    show(s.zoom,live)
    show(s.approve,pending)
    show(s.decline,pending)
    show(s.grant,admin && (demo||i?.paired))
  }
  async function refresh() {
    if (!enabled || loading || demo || access.readOnly() || !devices.length) return
    loading=true
    try {info=await api({action:'info'});broken=false}
    catch {broken=true}
    finally {loading=false;checked=Date.now();for(const s of slots.values()) update(s)}
  }
  function render(rows,lost) {
    if (!enabled) return
    wall.hidden=false
    devices=rows
    offline=lost
    $('screenHint').textContent=demo?t('Simulated PCs · Request a view, then simulate approval. Only generated samples stream in this tab.','가상 PC · 화면 요청 후 승인을 재현해 보세요. 이 탭 안에서만 예시 화면을 전송합니다.'):
      t('Tailscale · View only · Each request requires local approval. Operator grants last until the server restarts.','Tailscale · 보기 전용 · 매번 현장 승인이 필요합니다. 운영자 권한은 관리 서버 재시작 시 초기화됩니다.')
    $('noScreens').hidden=!!rows.length
    for (const [id,s] of slots) if (!rows.some(d=>d.id===id)) {
      release(s);s.frame.remove();slots.delete(id)
    }
    for (const row of rows) update(slots.get(row.id)??card(row.id))
    if (Date.now()-checked>5500) void refresh()
  }
  addEventListener('pagehide',()=>{for(const s of slots.values()) release(s)})
  if (enabled) setInterval(()=>{
    let count=0
    for (const s of slots.values()) if (s.call) {
      const x=s.call
      if (!seconds(x) || !demo && Date.now()-x.last>14000) release(s,'closed')
      else if(x.state==='connecting' && Date.now()-x.started>20000) release(s,'failed')
      else {update(s);if(x.state==='live')count++}
    }
    $('screenCount').textContent=count+' / 4  '+t('live','연결')
  },1000)
  return {render}
}
