'use strict'
function browserDesk({$,t,demo,center,access}){
 const enabled=demo||center&&location.hostname==='127.0.0.1'
 const show=(id,yes)=>{$(id).hidden=!yes}
 const say=text=>{$('deskMessage').textContent=text}
 let quick=false,cloud=false,aiOnly=false
 let last=0,pending=false,cache='',items=[],demoOpen=false,revealed=false,view=null
 const example=demo?studioDemo($,t):null
 const api=(action,data={})=>access.api('/desk',{...data,action})
 const failed=()=>say(t('Could not complete the request. Check permissions, connection and expiry.','요청에 실패했습니다. 권한, 연결과 유효 시간을 확인하세요.'))
 const act=(id,fn)=>$(id).onclick=async()=>{
   const el=$(id);el.disabled=true
   try{await fn()}catch{failed()}finally{el.disabled=false}
 }
 const reveal=()=>{
   show('saveExample',revealed)
   $('adCopy').textContent=revealed?t('Savor a Moonlight Café iced latte, now at 20% off from 2 to 5 pm!','달빛 카페 아이스 라테, 오후 2시부터 5시까지 20% 할인!'):t('Iced latte\n 20% off','아이스 라테 20% 할인')
   $('adMeta').textContent=revealed?t('Saved output · Qwen2.5-1.5B-Instruct · 2.8 s','저장된 생성 결과 · Qwen2.5-1.5B-Instruct · 3.7초'):''
   $('playAd').textContent=revealed?t('Show brief','제품만 보기'):t('Reveal host output','생성 결과 보기')
 }
 act('saveExample',()=>saveAdPoster('MOONLIGHT  /  CAFÉ',$('adCopy').textContent))
 act('playAd',()=>{revealed=!revealed;reveal()})
 act('tryDesk',()=>{
   demoOpen=!demoOpen
   if(demoOpen){
     $('deskPin').value='384216'
     $('registerDesk').checked=true
     $('allowWriter').checked=true
   }
   render()
 })
 act('factorStart',async()=>{
   const password=$('factorPassword').value
   $('factorPassword').value=''
   const res=await access.api('/factor',{action:'begin',password})
   $('factorSeed').textContent=res.seed
   show('verifyFactor',true);say('')
   setTimeout(()=>{if($('factorSeed').textContent===res.seed){$('factorSeed').textContent='';show('verifyFactor',false)}},300000)
 })
 act('factorConfirm',async()=>{
   const otp=$('factorCode').value.trim()
   $('factorCode').value=''
   const res=await access.api('/factor',{action:'confirm',otp})
   $('factorSeed').textContent=''
   $('backupValue').textContent=res.backup
   access.who().mfa=true
   show('recoveryBox',true)
   say('');render()
 })
 act('hideRecovery',()=>{$('backupValue').textContent='';show('recoveryBox',false)})
 act('deskLink',async()=>{
   const data={pin:$('deskPin').value,label:$('deskName').value.trim(),save:$('registerDesk').checked,ai:$('allowWriter').checked}
   if(!/^\d{6}$/.test(data.pin)||!data.label)return failed()
   if(demo){
     if(data.pin!=='384216'||items.length)return failed()
     items=[{label:data.label,owner:'admin',ai:data.ai,registered:data.save,auto:data.save,operators:false,can:true,online:true}]
     say(t('Example connection accepted. No real device was contacted.','예시 연결 승인 완료 · 실제 기기에 연결하지 않았습니다.'))
     display(items)
   }else{
     await api('link',data)
     say(t('Waiting for approval in the field browser.','현장 브라우저에서 연결을 승인하세요.'))
   }
   $('deskPin').value=''
 })
 function end(){
   const x=view;view=null
   if(x){x.pc?.close();clearInterval(x.interval)
     if(x.session)void api('stop',{id:x.id,session:x.session}).catch(()=>{})
   }
   $('deskVideo').srcObject=null
   $('deskWindow').close()
 }
 $('endDesk').onclick=end
 $('deskWindow').oncancel=end
 addEventListener('pagehide',end)
 async function watch(d){
   if(view)return
   if(demo){
     say(d.armed?t('Sample · the host can return to the selected window.','예시 · 지정 관리자가 선택된 창을 다시 열 수 있습니다.'):t('Sample · the person on site must approve.','예시 · 현장 승인이 필요합니다.'))
     return
   }
   const x=view={id:d.id,started:Date.now()}
   $('deskViewer').textContent=d.label
   $('deskWait').textContent=t('Waiting for the selected window…','화면 허용 대기 중…')
   $('deskWindow').showModal()
   try{
     const {session}=await api('request',{id:d.id})
     if(view!==x){await api('stop',{id:d.id,session});return}
     x.session=session
     const send=(act,data={})=>api(act,{...data,id:d.id,session})
     const step=async()=>{
       if(x.busy||x!==view)return
       x.busy=true
       try{
         const r=await send('poll')
         if(view!==x)return
         if(r.config&&!x.pc){
           $('deskWait').textContent=t('Connecting…','연결 중…')
           const pc=x.pc=new RTCPeerConnection(r.config)
           pc.ontrack=e=>{
             if(x!==view)return
             $('deskVideo').srcObject=new MediaStream([e.track])
             $('deskVideo').onplaying=()=>{$('deskWait').textContent=t('Live · video only','실시간 · 보기 전용')}
           }
           pc.onconnectionstatechange=()=>{if(view===x&&['failed','disconnected'].includes(pc.connectionState))end()}
           pc.addTransceiver('video',{direction:'recvonly'})
           await pc.setLocalDescription(await pc.createOffer())
           for(let i=0;i<50&&pc.iceGatheringState!=='complete';i++)await new Promise(r=>setTimeout(r,100))
           if(view===x)await send('offer',{offer:pc.localDescription.sdp})
         }
         if(r.answer&&x.pc&&!x.pc.remoteDescription)await x.pc.setRemoteDescription({type:'answer',sdp:r.answer})
         if(Date.now()-x.started>125000&&x.pc?.connectionState!=='connected')throw Error()
       }catch{if(view===x){end();say(t('View ended. Check approval and network if unexpected.','화면 보기가 종료됐습니다. 승인과 네트워크를 확인하세요.'))}}
       finally{x.busy=false}
     }
     x.interval=setInterval(step,1800)
     await step()
   }catch{end();failed()}
 }
 let target
 const modal=$('sendToDevice')
 function mode(){
   const m=$('dispatchMode').value
   show('dispatchBrief',m!=='poster')
   show('dispatchLanguage',m!=='poster'&&m!=='image')
   $('dispatchBrief').maxLength=m==='image'?380:4000
   $('dispatchNote').textContent=m==='poster'?t('Iced latte · 20% off · 2 to 5 pm','아이스 라테 · 오후 2~5시 · 20% 할인'):t('Omit sensitive data.','민감한 내용은 제외하세요.')
 }
 $('dispatchMode').onchange=mode
 $('dispatchClose').onclick=()=>modal.close()
 modal.onclose=()=>{target=null;$('dispatchBrief').value=''}
 function compose(d){
   target={id:d.id,grant:d.grant}
   $('dispatchTarget').textContent=d.label+' · '+d.id.slice(-5)
   $('dispatchLanguage').value=t('en','ko')
   mode();modal.showModal()
 }
 $('dispatchStart').onclick=async()=>{
   const to=target,m=$('dispatchMode').value,input=$('dispatchBrief').value.trim()
   if(!to||m!=='poster'&&!input)return $('dispatchBrief').focus()
   $('dispatchStart').disabled=true
   try{
     await api('dispatch',{...to,mode:m,input:m==='poster'?'':input,lang:$('dispatchLanguage').value})
     if(target===to)modal.close()
     say(t('Task queued. Look for the display receipt below.','작업이 등록됐습니다. 아래 표시 완료 여부를 확인하세요.'))
     await refresh()
   }catch{if(to===target)$('dispatchNote').textContent=t('Check device consent, task length and queue.','기기 수신 허용, 입력 길이와 대기열을 확인하세요.')}
   finally{$('dispatchStart').disabled=false}
 }
 function display(rows){
   const stamp=JSON.stringify([rows,t('en','ko'),access.who()?.role])
   if(cache===stamp)return
   cache=stamp
   $('browserList').replaceChildren(...rows.map(d=>{
     const line=document.createElement('div')
     line.className='deskLine'
     const title=document.createElement('strong')
     title.textContent=d.label
     const sub=document.createElement('small')
     sub.textContent=[d.owner,d.online?t('Online','온라인'):t('Offline','오프라인'),d.registered?t('Registered','등록됨'):t('Single use','일회용'),d.armed?t('Pre-authorized','사전 허용 중'):t('Ask each time','매회 승인')].join(' · ')
     if(d.registered){
       sub.textContent+=' · '+(d.paused?t('Paused','연결 일시 중지'):d.auto?
         (d.online?t('Auto-connect on','자동 연결 켜짐'):t('Waiting for device tab','자동 연결 대기 · 기기 탭 필요')):
         t('Manual reconnect','기기에서 수동 연결'))
     }
     if(d.webApp&&!d.inboxInstalled)sub.textContent=[d.owner,t('ShareS web app','ShareS 웹 앱'),t('Online','온라인'),
       d.auto?t('Auto-connect on','자동 연결 켜짐'):t('Manual','수동 연결'),d.grant?t('Ready to receive','작업 수신 대기'):''].filter(Boolean).join(' · ')
     if(d.inboxInstalled){
       sub.textContent=[d.owner,t('Windows Inbox','Windows 전용 앱'),d.paused?t('Paused','연결 일시 중지'):
         d.inboxOnline?t('Online','온라인'):t('Offline','오프라인'),d.ai?
         (d.grant?t('Ready to receive','작업 수신 대기'):t('Waiting for app','앱 연결 대기')):t('AI disabled','AI 꺼짐')].join(' · ')
     }
     if(!d.inboxInstalled&&!demo&&d.ai&&d.online&&d.can&&access.admin()&&!d.grant)
       sub.textContent+=t(' · Select “Allow incoming tasks” on the device',' · 기기에서 “이 탭에서 작업 받기”를 선택하세요')
     title.append(sub);line.append(title)
     function button(label,fn){
       const el=document.createElement('button')
       el.textContent=label
       el.onclick=async()=>{el.disabled=true;try{await fn();if(demo)display(items);else await refresh()}catch{failed()}finally{el.disabled=false}}
       line.append(el)
     }
     if(!demo&&access.admin()&&d.grant)button(t('Send AI task','AI 작업 보내기'),()=>compose(d))
     if(!quick&&!aiOnly&&d.can&&(d.browserOnline??d.online)&&!d.busy)button(t('Request window','창 보기 요청'),()=>watch(d))
     if(access.admin()){
       const amend=async key=>{
         if(demo)d[key]=!d[key]
         else await api('permissions',{id:d.id,ai:d.ai,operators:d.operators,cloud:d.cloud,[key]:!d[key]})
       }
       if(d.registered&&(demo||d.owner===access.who().name)){
         if(d.inboxInstalled)button(t('Unlink Inbox','앱만 해제'),async()=>{
           if(confirm(t('Disconnect just the Inbox app?','기존 브라우저 등록을 유지하고 앱 연결만 해제할까요?')))await api('unlinkInbox',{id:d.id})
         })
         button(d.ai?t('Disable AI','AI 끄기'):t('Allow AI','AI 허용'),()=>amend('ai'))
         if(cloud&&d.ai)button(d.cloud?t('Disable OpenAI','OpenAI 끄기'):t('Allow paid OpenAI','유료 OpenAI 허용'),()=>amend('cloud'))
         button(d.operators?t('Revoke operators','운영자 회수'):t('Allow operators','운영자 허용'),()=>amend('operators'))
         if(demo)button(d.armed?t('Stop pre-approval','사전 허용 중지'):t('Simulate local pre-approval','현장 사전 허용 재현'),()=>{d.armed=!d.armed})
       }
       if(d.registered&&!quick&&(demo||d.owner===access.who().name)){
         if(d.paused)button(t('Resume connection','연결 재개'),async()=>{
           if(demo){d.paused=false;d.online=true}
           else await api('reconnect',{id:d.id})
           say(d.inboxInstalled?t('Waiting for Inbox','전용 앱 자동 연결 대기 중'):d.auto?t('Waiting for the device tab to reconnect.','기기 탭이 열려 있으면 자동으로 연결됩니다.'):t('Reconnect in the saved browser.','기기에서 등록 기기로 연결을 누르세요.'))
         })
         else button(t('Pause connection','연결 일시 중지'),async()=>{
           if(demo){d.online=false;d.armed=false;d.paused=true}
           else await api('revoke',{id:d.id})
         })
       }else if(d.online)button(t('Disconnect','연결 종료'),async()=>{if(!demo)await api('revoke',{id:d.id});else{items=[];$('deskPin').value='384216'}})
       if(d.registered)button(t('Unregister','등록 해제'),async()=>{
         if(demo){items=[];$('deskPin').value='384216'}
         else if(confirm(t('Unregister ','등록 해제 ')+d.label+'?'))await api('remove',{id:d.id})
       })
     }
     return line
   }))
 }
 function queueView(rows){
   $('adminQueue').hidden=!rows.length
   $('hostTasks').replaceChildren(...rows.map(job=>{
     const row=document.createElement('div'),title=document.createElement('span')
     row.className='taskLine'
     title.textContent=[job.label,job.mode,job.provider,job.shown?t('Displayed','기기 표시 완료'):job.host&&job.state==='done'?t('Waiting for display','기기 표시 대기'):job.state,job.position?'#'+job.position:(job.elapsed/1000).toFixed(1)+' s'].join(' · ')
     row.append(title)
     if(['queued','running'].includes(job.state)){
       const b=document.createElement('button')
       b.textContent=t('Cancel','취소')
       b.onclick=async()=>{try{await api('cancelJob',{id:job.id});await refresh()}catch{failed()}}
       row.append(b)
     }
     return row
   }))
 }
 async function refresh(){
   if(pending||demo||!access.who()?.mfa||access.readOnly())return
   pending=true
   try{
     const r=await api('list')
     quick=r.quick;cloud=r.cloud;aiOnly=!!r.aiOnly
     show('autoGuide',!quick)
     $('registerDesk').disabled=quick
     if(quick)$('registerDesk').checked=false
     if(r.portal)$('portalURL').href=r.portal
     else $('portalURL').removeAttribute('href')
     $('portalURL').hidden=!r.portal
     if(access.admin())queueView(r.jobs)
     $('portalURL').textContent=r.portal
     $('allowWriter').disabled=!r.enabled
     $('portalTip').textContent=!r.portal?t('Link expired. Restart the host.','링크 만료 · 메인 PC에서 다시 실행하세요.'):quick?t('20 min Cloudflare trial · No registration or auto-connect. AI samples only.','20분 임시 링크 · 기기 등록과 자동 연결 불가 · Cloudflare 중계 · AI 예제 전용'):(r.portal.startsWith('http:')?t('Local test link only. Configure HTTPS to invite other devices.','이 PC 전용 테스트 링크입니다. 다른 기기 연결에는 HTTPS 설정이 필요합니다.'):t('Open on the field device. Enter its code here.','현장 기기에서 링크를 열고 생성된 코드를 여기에 입력하세요.'))+' · '+(r.providers.map(p=>p.id).join(' / ')||t('No model enabled','모델 미설정'))
     if(r.devices.some(d=>d.online)&&$('deskMessage').textContent===t('Waiting for approval in the field browser.','현장 브라우저에서 연결을 승인하세요.'))say('')
     display(r.devices)
   }catch{failed()}finally{pending=false;last=Date.now()}
 }
 function render(){
   const user=access.who()
   show('connect',enabled&&!!user)
   if(!enabled||!user||!access.admin()){queueView([]);if(modal.open)modal.close()}
   if(!demo&&(!user||!user.mfa||access.readOnly())){
     $('portalURL').removeAttribute('href')
     $('portalURL').textContent=''
     $('browserList').replaceChildren()
     cache=''
   }
   if(!enabled||!user)return
   const viewer=access.readOnly()
   show('showcase',demo)
   show('deskOps',!viewer&&(demo?demoOpen:user.mfa))
   show('factorBox',!demo&&!viewer&&!user.mfa)
   show('deskAdmin',access.admin())
   $('deskState').textContent=demo?t('Interactive sample','체험용 예시'):viewer?t('Read only','조회 전용'):user.mfa?t('2FA verified','2단계 인증 완료'):t('2FA required','2단계 인증 필요')
   if(demo){
     $('portalTip').textContent=t('Demo only · use 384216. No passwords or real device codes.','체험 전용 · 384216을 사용하세요. 실제 코드와 암호는 입력하지 마세요.')
     $('tryDesk').disabled=viewer
     $('tryDesk').textContent=demoOpen?t('Hide access','접속 접기'):t('Try access','접속 체험')
     example()
     reveal()
     for(const d of items)d.can=access.admin()||!viewer&&d.operators
     display(items)
   }else if(Date.now()-last>3500)void refresh()
 }
 if(enabled&&!demo)setInterval(()=>{if(Date.now()-last>3500)void refresh()},2000)
 return {render}
}
