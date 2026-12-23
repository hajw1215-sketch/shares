'use strict'
;(()=>{
 const $=id=>document.getElementById(id)
 const ko=navigator.language.startsWith('ko'),t=(a,b)=>ko?b:a
 if(ko){document.documentElement.lang='ko';document.querySelectorAll('[data-ko]').forEach(el=>el.textContent=el.dataset.ko)}
 const storage='shares.browser.v1'
 let ticket,info,stream,pc,untune,armedUntil=0,sharing,choosing=false,working=false,last=0,ending=false
 const show=(id,yes)=>{$(id).hidden=!yes}
 const notice=message=>{$('note').textContent=message}
 const error=()=>notice(t('Connection unavailable. Check the host or try again.','연결할 수 없습니다. 메인 PC를 확인하거나 다시 시도하세요.'))
 function stored(){try{return localStorage.getItem(storage)}catch{return null}}
 function clear(){try{localStorage.removeItem(storage)}catch{}}
 async function api(action,data={},token=ticket){
   const res=await fetch('/join',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
     body:JSON.stringify({action,...data}),signal:AbortSignal.timeout(action==='ad'?65000:7000)})
   if(!res.ok)throw Error()
   return res.json()
 }
 const bench=workbench({$,api,t,show,ko})
 function resetPeer(){
   untune?.();untune=null;pc?.close();pc=null;sharing=null
 }
 function release(){
   resetPeer()
   stream?.getTracks().forEach(tr=>tr.stop())
   stream=null;armedUntil=0
   $('preview').srcObject=null
   show('preview',false);show('stop',false)
 }
 function stop(){
   release()
   if(ticket)void api('disarm').catch(()=>{})
   $('viewStatus').textContent=t('Sharing stopped','공유 종료')
 }
 function reset(){
   release();ticket=info=null
   bench.reset()
   for(const id of ['confirm','waiting','leave','linked'])show(id,false)
   show('saveAd',false);$('saveAd').onclick=null
   $('pin').textContent=$('adResult').textContent=$('warning').textContent=''
   show('start',true)
   show('resume',!!stored());show('erase',!!stored());show('fresh',!stored())
 }
 async function leave(forget=false){
   if(ending)return
   ending=true
   const token=ticket
   reset()
   try{
     if(token)await api(forget?'forget':'leave',{},token)
     if(forget)clear()
     notice(t('Disconnected','연결 종료'))
   }catch{error()}finally{ending=false;reset()}
 }
 $('leave').onclick=$('reject').onclick=()=>leave()
 $('forget').onclick=()=>leave(true)
 $('erase').onclick=()=>{
   if(confirm(t('Clear the local key? Ask the host to remove the registration too.','로컬 키를 지울까요? 관리 PC에서도 등록을 해제하세요.'))){clear();reset()}
 }
 async function open(resume){
   if(working||ending||ticket)return
   working=true
   try{
     const row=await api(resume?'resume':'new',{},resume?stored():null)
     ticket=row.ticket;last=Date.now()
     show('start',false);show('leave',true);notice('')
     if(row.pin){$('pin').textContent=row.pin;show('waiting',true)}
   }catch{error()}finally{working=false}
   void poll()
 }
 $('fresh').onclick=()=>open(false)
 $('resume').onclick=()=>open(true)
 $('accept').onclick=async()=>{
   const inv=info?.invite
   if(!inv||working)return
   working=true
   try{
     const reply=await api('accept',{ai:inv.ai,save:inv.save})
     if(reply.credential){
       try{localStorage.setItem(storage,reply.credential)}
       catch{await leave(true);notice(t('Browser storage required.','브라우저 저장소가 필요합니다.'))}
     }
   }catch{error()}finally{working=false;void poll()}
 }
 $('create').onclick=async()=>{
   const token=ticket
   const product=$('product').value.trim()
   show('saveAd',false);$('create').disabled=true
   $('adResult').textContent=t('Writing on the host…','메인 PC에서 작성 중…')
   try{
     const row=await api('ad',{product:$('product').value.trim(),offer:$('offer').value.trim(),lang:ko?'ko':'en'})
     if(token===ticket&&info?.device?.model){
       $('adResult').textContent=row.text+'\n\n'+row.model
       show('saveAd',true)
       $('saveAd').onclick=()=>{if(!saveAdPoster(product,row.text))notice(t('Try a shorter brief.','짧은 문구로 다시 시도하세요.'))}
     }
   }catch{if(token===ticket)$('adResult').textContent=t('Check both inputs and the host model. Retry after 10 seconds.','두 입력과 모델을 확인하고 10초 후 다시 시도하세요.')}
   finally{$('create').disabled=false}
 }
 async function approve(auto){
   const call=info.call
   if(!call||sharing||!stream||auto&&(!call.auto||Date.now()>=armedUntil))return
   sharing=call.id
   try{await api('approve',{session:call.id,auto})}catch{stop()}
 }
 async function choose(arm){
   if(choosing||stream||!info?.device||arm&&info.call||!arm&&!info.call)return
   const token=ticket,id=info.call?.id
   choosing=true
   $('warning').textContent=''
   let media
   try{
     media=await navigator.mediaDevices.getDisplayMedia({monitorTypeSurfaces:'exclude',video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:15,max:15}},audio:false})
     if(ticket!==token||info?.call?.id!==id||Date.now()-last>9000)throw Error()
     stream=media
     const track=stream.getVideoTracks()[0]
     if(track.getSettings().displaySurface==='monitor')throw Error()
     track.onended=()=>{if(stream===media)stop()}
     $('preview').srcObject=media
     show('preview',true);show('stop',true)
     if(arm){
       armedUntil=Date.now()+3600000
       await api('arm')
     }else await approve(false)
   }catch{
     media?.getTracks().forEach(tr=>tr.stop())
     if(token===ticket){stop();$('warning').textContent=t('Select a tab or a window. Sharing was cancelled or unavailable.','창 또는 탭을 선택하세요. 공유가 취소되었거나 사용할 수 없습니다.')}
   }finally{choosing=false}
 }
 $('arm').onclick=()=>choose(true)
 $('share').onclick=()=>choose(false)
 $('stop').onclick=stop
 $('decline').onclick=()=>void api('decline',{session:info.call?.id}).catch(error)
 async function send(call){
   const peer=pc=new RTCPeerConnection(call.config)
   peer.onconnectionstatechange=()=>{if(peer===pc&&['failed','disconnected'].includes(peer.connectionState))stop()}
   await peer.setRemoteDescription({type:'offer',sdp:call.offer})
   const [tx]=peer.getTransceivers()
   tx.direction='sendonly'
   await tx.sender.replaceTrack(stream.getVideoTracks()[0])
   await peer.setLocalDescription(await peer.createAnswer())
   for(let i=0;i<50&&peer.iceGatheringState!=='complete';i++)await new Promise(r=>setTimeout(r,100))
   if(pc!==peer)return
   untune=tuneVideo(peer,tx.sender,()=>true)
   await api('answer',{session:call.id,answer:peer.localDescription.sdp})
 }

 async function poll(){
   if(!ticket||working||ending)return
   working=true
   const token=ticket
   try{
     const row=await api('status')
     if(ticket!==token)return
     info=row;last=Date.now()
     const {invite,device,call}=row
     show('waiting',!invite&&!device);show('confirm',invite);show('linked',device)
     if(invite||device)$('pin').textContent=''
     if(invite)$('invitation').textContent=[invite.owner,invite.label,invite.save?t('Register this browser','브라우저 등록'):t('10 minutes','10분'),invite.ai?t('AI enabled','AI 사용 허용'):t('No AI','AI 미사용')].join(' · ')
     if(!device)return
     notice(device.label+' · '+device.owner+' · '+Math.ceil(row.remaining/60000)+t(' min left','분 남음'))
     show('forget',device.registered)
     show('screenSection',!row.quick)
     bench.update(row.work)
     show('ads',!!device.model)
     $('model').textContent=device.model??''
     if(!device.model){$('adResult').textContent='';show('saveAd',false);$('saveAd').onclick=null}
     if(sharing&&sharing!==call?.id){if(armedUntil)resetPeer();else release()}
     if(armedUntil&&!row.armed&&!choosing)release()
     if(call&&stream&&armedUntil&&call.auto&&!sharing&&!choosing)await approve(true)
     if(call?.offer&&sharing===call.id&&stream&&!pc)await send(call)
     const armed=!!armedUntil&&!!stream
     $('viewStatus').textContent=call?call.name+' · '+(sharing?t('Sharing now','공유 중'):t('Requests a view','화면 요청 중')):
       armed?t('Window ready for ','창 공유 대기 · ')+device.owner+' · '+Math.ceil(row.armed/60000)+' min':t('No screen shared','공유 중인 화면 없음')
     $('explain').textContent=device.registered&&!stream&&!call?t('Optional. Allow only '+device.owner+' to return to one selected window for up to an hour while this tab stays open.','선택 사항 · 이 탭이 열린 동안 '+device.owner+'만 선택한 창에 최대 한 시간 동안 다시 접속할 수 있습니다.'):''
     if(armed&&call&&!call.auto&&!sharing)$('explain').textContent=t('Stop pre-authorization before sharing with an operator.','운영자에게 공유하려면 먼저 사전 허용을 중지하세요.')
     show('arm',device.registered&&!stream&&!call)
     show('share',call&&!stream&&!choosing)
     show('decline',call&&!sharing)
   }catch{if(ticket===token){reset();error()}}
   finally{working=false}
 }
 setInterval(()=>{
   if(ticket&&Date.now()-last>16000){reset();error()}
   if(armedUntil&&Date.now()>=armedUntil)stop()
   void poll()
 },1600)
 addEventListener('pagehide',()=>{if(ticket)void api('leave').catch(()=>{});reset()})
 $('product').value=t('Moonlight Café iced latte','달빛 카페 아이스 라테')
 $('offer').value=t('20% off from 2 to 5 pm','오후 2시부터 5시까지 20% 할인')
 reset()
})()
