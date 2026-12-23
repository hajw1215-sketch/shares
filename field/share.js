// Only the on-site click can open the browser's capture picker.
'use strict'
;(()=>{
  const $=id=>document.getElementById(id)
  const ko=navigator.language.startsWith('ko'),t=(en,kr)=>ko?kr:en
  document.documentElement.lang=ko?'ko':'en'
  const token=location.hash.slice(1)
  history.replaceState(null,'','/')
  let request,active,choosing=false,polling=false,last=0
  const api=async data=>{
    const result=await fetch('/consent',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(data),signal:AbortSignal.timeout(4500)})
    if (!result.ok) throw Error()
    return result.json()
  }
  function stop(signal=true) {
    const id=active?.id??request?.id
    if (active) {
      active.untune?.()
      active.pc?.close()
      active.stream.getTracks().forEach(track=>track.stop())
      $('surface').srcObject=null
      $('surface').hidden=true
    }
    request=active=null
    $('end').hidden=$('permit').hidden=true
    if (id && signal) void api({action:'stop',id}).catch(()=>{})
  }
  $('local').textContent=t('On this PC only','현장 PC 전용')
  $('tip').textContent=t('Stay on this page. Stop here or use the browser sharing indicator at any time.','이 탭을 유지하세요. 여기서 또는 브라우저의 공유 표시줄에서 언제든지 중지할 수 있습니다.')
  $('permit').textContent=t('Approve & choose a window','승인하고 창 선택')
  $('end').onclick=()=>stop()
  function draw(row) {
    const sharing=!!active,pending=row.state==='pending'
    $('title').textContent=sharing?t('Sharing this view','화면 공유 중'):pending?t('Allow this person to view a screen?','이 사용자의 화면 열람을 허용할까요?'):t('Waiting for a request','화면 보기 요청 대기 중')
    $('actor').textContent=(row.name?row.name+'  ·  ':'')+row.peer+(row.remaining?'  ·  '+Math.ceil(row.remaining/1000)+'s':'')
    $('copy').textContent=pending||sharing?t('View only for up to 10 minutes. No audio or remote input. Choose a window without sensitive information. The viewer could make a copy.','최대 10분간 보기 전용으로 공유합니다. 소리와 원격 입력은 제외됩니다. 상대방이 화면을 복사할 수 있으므로 민감한 정보가 없는 창을 선택하세요.'):
      t('Nothing is shared. Verify the account and paired management PC before accepting.','현재 공유 중인 화면이 없습니다. 승인 전에 계정과 페어링된 관리 PC 주소를 확인하세요.')
    $('permit').hidden=!pending||choosing||sharing
    $('end').hidden=!pending&&!sharing
    $('end').textContent=sharing?t('Stop sharing','공유 중지'):t('Decline','거절')
  }
  async function poll() {
    if (polling) return
    polling=true
    try {
      const row=await api({action:'status'})
      last=Date.now()
      if (active && row.id!==active.id) stop(false)
      request=row
      if (row.state==='sharing' && !active) {
        $('title').textContent=t('Sharing in another tab','다른 탭에서 공유 중')
        $('permit').hidden=true
        $('actor').textContent=row.name+'  ·  '+row.peer
        $('copy').textContent=t('You can end sharing from this tab too.','이 탭에서도 공유를 중지할 수 있습니다.')
        $('end').textContent=t('Stop sharing','공유 중지')
        $('end').hidden=false
        return
      }
      draw(row)
    } catch {
      stop()
      $('title').textContent=t('Disconnected. Reopen from the ShareS tray.','연결이 종료되었습니다. ShareS 트레이에서 다시 여세요.')
      $('actor').textContent=$('copy').textContent=''
    } finally {polling=false}
  }
  $('permit').onclick=async()=>{
    const row=request
    if (!row || row.state!=='pending' || choosing || active) return
    choosing=true
    $('permit').hidden=true
    $('warning').textContent=''
    let stream
    try {
      stream=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:15,max:15}},audio:false})
      if (request?.id!==row.id || request.state!=='pending' || Date.now()-last>10000) throw Error()
      const track=stream.getVideoTracks()[0]
      const item=active={id:row.id,stream}
      track.onended=()=>{if(active===item)stop()}
      const pc=item.pc=new RTCPeerConnection({iceServers:[]})
      pc.onconnectionstatechange=()=>{if(active===item && ['failed','disconnected'].includes(pc.connectionState))stop()}
      $('surface').srcObject=stream
      $('surface').hidden=false
      draw(row)
      await pc.setRemoteDescription({type:'offer',sdp:row.offer})
      const [trans]=pc.getTransceivers()
      trans.direction='sendonly'
      await trans.sender.replaceTrack(track)
      await pc.setLocalDescription(await pc.createAnswer())
      if (pc.iceGatheringState!=='complete') await new Promise(resolve=>{
        const timer=setTimeout(resolve,4500)
        pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timer);resolve()}}
      })
      if (active!==item || track.readyState!=='live') throw Error()
      item.untune=tuneVideo(pc,trans.sender,()=>request?.detail===true)
      await api({action:'answer',id:item.id,answer:pc.localDescription.sdp})
      setTimeout(()=>{if(active===item && pc.connectionState!=='connected')stop()},22000)
      setTimeout(()=>{if(active===item)stop()},600000)
    } catch {
      stream?.getTracks().forEach(track=>track.stop())
      if (request?.id===row.id) stop()
      $('warning').textContent=t('Sharing cancelled or unavailable. Ask for a new request.','취소되었거나 공유할 수 없습니다. 새 요청이 필요합니다.')
    } finally {choosing=false;void poll()}
  }
  addEventListener('pagehide',()=>stop(!!active))
  setInterval(()=>{if(active && Date.now()-last>13000)stop();void poll()},2000)
  void poll()
})()
