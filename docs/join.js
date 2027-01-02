'use strict'
;(()=>{
 const $=id=>document.getElementById(id)
 const ko=navigator.language.startsWith('ko'),t=(a,b)=>ko?b:a
 if(ko){document.documentElement.lang='ko';document.querySelectorAll('[data-ko]').forEach(el=>el.textContent=el.dataset.ko)}
 const displayMode=typeof matchMedia==='function'?matchMedia('(display-mode: standalone)'):null
 const asApp=()=>!!displayMode?.matches
 let installPrompt,reportedMode,sampleBusy=false,shownSample
 if('serviceWorker' in navigator&&location.protocol==='https:')
   navigator.serviceWorker.register('/shares-worker.js',{scope:'/'}).catch(()=>{})
 addEventListener('beforeinstallprompt',event=>{
   event.preventDefault();installPrompt=event
   show('installPwa',!asApp())
 })
 $('installPwa').onclick=async()=>{
   const pending=installPrompt
   if(!pending)return
   installPrompt=null;show('installPwa',false)
   try{await pending.prompt();await pending.userChoice}catch{}
 }
 addEventListener('appinstalled',()=>{
   installPrompt=null;show('installPwa',false)
   $('pwaGuide').textContent=t('Open ShareS, then close the old tab with ×.','ShareS 앱을 연 뒤 기존 탭만 ×로 닫으세요. 연결 종료는 누르지 마세요.')
 })
 displayMode?.addEventListener('change',()=>{if(info?.device?.registered)void webState(info)})
 const storage='shares.browser.v1'
 let ticket,info,stream,pc,untune,armedUntil=0,sharing,choosing=false,working=false,last=0,ending=false
 const show=(id,yes)=>{$(id).hidden=!yes}
 const notice=message=>{$('note').textContent=message}
 const error=()=>notice(t('Connection unavailable. Check the host or try again.','연결할 수 없습니다. 메인 PC를 확인하거나 다시 시도하세요.'))
 function stored(){try{return localStorage.getItem(storage)}catch{return null}}
 const flag=name=>{try{return localStorage.getItem(storage+'.'+name)==='1'}catch{return false}}
 function setFlag(name,on){
   try{
     if(on)localStorage.setItem(storage+'.'+name,'1')
     else localStorage.removeItem(storage+'.'+name)
     return true
   }catch{return false}
 }
 function stopInbox(){setFlag('inbox',false);$('autoInbox').checked=false}
 function clear(){setFlag('auto',false);stopInbox();try{localStorage.removeItem(storage)}catch{}}
 let retry,attempt=0,epoch=0,unloading=false,feed,skipFeedUntil=0
 function endFeed(){feed?.abort();feed=null}
 async function watch(waiting=false){
   const token=waiting?stored():ticket
   if(!token||feed||unloading||Date.now()<skipFeedUntil)return
   const controller=feed=new AbortController()
   let timeout
   const arm=()=>{clearTimeout(timeout);timeout=setTimeout(()=>controller.abort(),12500)}
   arm()
   try{
     const res=await fetch('/join',{method:'POST',redirect:'error',headers:{
       'Content-Type':'application/json',Authorization:'Bearer '+token
     },body:JSON.stringify({action:'watch',waiting}),signal:controller.signal})
     if(!res.ok||!res.body||!res.headers.get('content-type')?.includes('x-ndjson'))throw Error()
     const reader=res.body.getReader(),decoder=new TextDecoder()
     let buffer=''
     while(feed===controller){
       const {value,done}=await reader.read()
       if(done||feed!==controller)break
       buffer+=decoder.decode(value,{stream:true})
       if(buffer.length>262144)throw Error()
       const rows=buffer.split('\n')
       buffer=rows.pop()
       if(!rows.length)continue
       arm()
       const state=JSON.parse(rows.at(-1))
       if(waiting){
         if(!automatic()||stored()!==token||state.state==='ready'||state.state==='manual')break
       }else if(token===ticket)await poll(state)
       else break
     }
   }catch{
     if(feed===controller)skipFeedUntil=Date.now()+60000
   }finally{
     clearTimeout(timeout)
     if(feed===controller){
       endFeed()
       if(waiting&&automatic()&&!ticket)void open(true,true)
     }
   }
 }

 const automatic=()=>!!stored()&&flag('auto')&&!unloading
 // The update check never issues a job or grants a permission.
 const version=document.querySelector?.('meta[name="shares-ui"]')?.content
 let workspaceHealth='pending',checkRelease=()=>{}
 if(version){
   let touched=Date.now(),checking=false,announced,again
   for(const event of ['pointerdown','keydown','input'])addEventListener(event,()=>{touched=Date.now()},true)
   const dirty=()=>Array.from(document.querySelectorAll('textarea,input:not([type]),input[type="text"],input[type="file"]')).some(el=>el.value!==el.defaultValue)
   const canSwap=()=>automatic()&&ticket&&info?.device?.registered&&info.device.auto&&!info.invite&&!info.call&&!sharing&&!armedUntil&&!stream&&!choosing&&!ending&&
     !dirty()&&!cafeLab?.ordering&&Date.now()-touched>30000&&!info.workspace?.job?.active&&!info.desktop?.setup&&!info.report?.active&&
     !['building','first','repairing','retry'].includes(info.frame?.stage)&&
     ![info.cafe?.job,info.dispatch?.job,info.checkout].some(j=>j&&!['verified','restored','failed','expired','cancelled','revoked','no-failure'].includes(j.stage))&&
     !info.work?.jobs?.some(j=>['waiting','queued','running','offered'].includes(j.state))
   const checkUI=async()=>{
     if(checking)return
     if(!canSwap()){workspaceHealth='busy';return}
     const session=ticket,manifest=info.ui
     const valid=()=>ticket===session&&canSwap()&&info.ui?.version===manifest?.version
     checking=true
     try{
       let next=manifest?.version
       if(!manifest){
        const req=await fetch('/ui-version.txt',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)})
        if(!req.ok){workspaceHealth='offline';return}
        next=await req.text()
        if(!valid())return
       }
       if(!/^[a-f0-9]{64}$/.test(next)){workspaceHealth='blocked';return}
       if(next===version){
        workspaceHealth='ready'
        sessionStorage.removeItem('shares.ui.pending')
        return
       }
       workspaceHealth='pending'
       if(!canSwap())return
       const pending=sessionStorage.getItem('shares.ui.pending')?.split('|')||[]
       if(pending[0]===next&&Date.now()-Number(pending[1])<180000)return
       // A successful heartbeat alone does not prove that the next UI can load.
       // Never navigate to a proxy page or trust URLs supplied by a message.
       for(const path of ['/','/join.js','/workspace.js','/workspace-worker.js']){
         if(!valid())return
         const integrity=manifest?.integrity?.[path]
         if(!/^sha256-[A-Za-z0-9+/]{43}=$/.test(integrity)){workspaceHealth='blocked';return}
         const fresh=await fetch(path,{integrity,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)})
         const type=fresh.headers.get('content-type')?.split(';')[0]
         if(!fresh.ok||type!==(path==='/'?'text/html':'text/javascript')){workspaceHealth='blocked';return}
         if(path==='/'){
           if(!(await fresh.text()).includes('<meta name="shares-ui" content="'+next+'">')){workspaceHealth='blocked';return}
         }else await fresh.arrayBuffer()
       }
       if(!valid())return
       sessionStorage.setItem('shares.ui.pending',next+'|'+Date.now())
       location.reload()
     }catch{workspaceHealth='offline'}finally{checking=false}
   }
   checkRelease=()=>{
     if(!ticket||!info?.ui||announced===info.ui.version)return
     announced=info.ui.version
     clearTimeout(again)
     again=setTimeout(checkUI,Math.max(0,30050-(Date.now()-touched)))
   }
   setInterval(checkUI,45000)
   addEventListener('online',checkUI)
   addEventListener('pageshow',checkUI)
   document.addEventListener?.('visibilitychange',()=>{if(!document.hidden)void checkUI()})
 }
 function cancelRetry(){
   clearTimeout(retry);retry=null;show('pauseRetry',false)
   if(!ticket)endFeed()
 }
 function schedule(reason){
   cancelRetry()
   if(ticket||ending||!automatic())return
   const paused=reason==='paused',busy=reason==='busy'
   const delay=paused?6000:busy?10000:Math.min(30000,1000*2**Math.min(attempt++,5))
   notice(paused?t('Paused by the host. Waiting for resume.','메인 PC에서 연결을 일시 중지했습니다. 재개를 기다립니다.'):
     busy?t('Close the other ShareS tab with ×. Waiting for that session to finish.','기존 ShareS 탭만 ×로 닫아 주세요. 자동으로 다시 연결합니다.'):
     t('Connection lost. Retrying automatically.','연결이 끊겨 자동으로 다시 연결합니다.'))
   show('pauseRetry',true)
   if((paused||busy)&&Date.now()>=skipFeedUntil)void watch(true)
   else retry=setTimeout(()=>{if(automatic())void open(true,true)},delay)
 }
 $('pauseRetry').onclick=()=>{epoch++;cancelRetry();setFlag('auto',false);stopInbox();notice(t('Auto-connect off','자동 연결 중지'))}
 addEventListener('online',()=>{if(automatic()&&!ticket)void open(true,true)})
 addEventListener('storage',e=>{
   if((e.key===storage&&e.newValue!==e.oldValue)||e.key===null){
     epoch++;cancelRetry()
     if(ticket)void api('leave').catch(()=>{})
     reset()
   }
   if(!flag('auto'))cancelRetry()
 })
 async function api(action,data={},token=ticket){
   const res=await fetch('/join',{method:'POST',keepalive:action==='leave',redirect:'error',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
     body:JSON.stringify({action,...data}),signal:AbortSignal.timeout(action==='ad'?65000:7000)})
   if(!res.ok)throw Object.assign(Error(),{status:res.status})
   return res.json()
 }
 async function webState(row){
   const standalone=asApp(),token=ticket
   show('webInstall',!standalone&&row.device.registered)
   show('webInbox',standalone&&row.device.registered)
   $('joinHeading').textContent=standalone?t('Your AI inbox','AI 작업함'):t('Connect to a host','메인 PC에 연결')
   if(!row.device.registered)return
   const receiving=!!row.work?.display
   $('appReady').textContent=row.device.label+' · '+(receiving?t('Ready to receive','작업 수신 대기'):t('Connected','연결됨'))
   if(standalone&&reportedMode!==receiving||!standalone&&reportedMode!==undefined){
     const previous=reportedMode
     reportedMode=standalone?receiving:undefined
     try{await api('webApp',{standalone})}catch{if(ticket===token)reportedMode=previous}
   }
   if(token!==ticket)return
   const id=row.sample,job=id&&row.work?.jobs.find(j=>j.id===id)
   show('webTrial',standalone&&receiving&&!!job)
   if(!standalone||!receiving||!job||shownSample===id||sampleBusy)return
   const phase=$('trialPhase')
   if(job.state!=='done'){
     phase.textContent=['failed','cancelled'].includes(job.state)?t('Test stopped','수신 테스트 중지'):t('Host is writing a café ad…','메인 PC가 카페 광고 문구를 작성 중입니다…')
     return
   }
   sampleBusy=true
   try{
     const result=await api('result',{id})
     if(ticket!==token||!result.text||!asApp())return
     $('trialResult').textContent=result.text
     phase.textContent=t('Received from the host','메인 PC에서 수신 완료')
     if(document.visibilityState!=='visible')return
     await new Promise(requestAnimationFrame)
     if(ticket!==token||!asApp()||document.visibilityState!=='visible'||info?.sample!==id)return
     await api('sampleRendered',{id})
     if(ticket===token)shownSample=id
   }catch{if(ticket===token)phase.textContent=t('Checking delivery…','수신 상태 확인 중…')}
   finally{sampleBusy=false}
 }
 function desktop(row){
   const x=row.desktop,s=x?.setup
   show('desktopInbox',!asApp()&&row.device.registered&&(!!row.inbox||!!x))
   show('setupBox',!!x);show('zipHelp',!x)
   show('downloadInbox',!x?.installed&&!s)
   show('setupHint',!x?.installed&&!s)
   show('setupConfirm',!!s&&!s.approved)
   if(!x)return
   $('downloadInbox').textContent=t('Install ShareS Inbox for Windows','Windows 전용 앱 설치 파일 받기')
   if(s||x.installed)$('downloadNote').textContent=''
   if(s&&!s.approved){
     $('setupTitle').textContent=row.device.label+t(' · Approve Inbox?',' · 앱을 연결할까요?')
     $('setupTag').textContent=s.tag
     $('setupRights').textContent=t('Receive the host’s text and artwork. ','메인 PC가 보내는 글과 그림을 받습니다. ')+
       (s.startup?t('Opens at Windows sign-in.','Windows 로그인 시 자동 실행합니다.'):t('Launch manually.','앱을 직접 실행합니다.'))
   }
   $('setupState').textContent=x.installed?(x.online?t('Inbox connected. You can close this tab.','전용 앱 연결 완료 · 이제 이 탭을 닫아도 됩니다.'):t('Inbox registered · Waiting for the app','전용 앱 등록됨 · 앱 접속 대기 중')):
     s?.approved?t('Approved. Waiting for setup…','승인 완료 · 설치 중…'):''
 }
 for(const id of ['allowSetup','denySetup'])$(id).onclick=async()=>{
   const s=info?.desktop?.setup
   if(!s||s.approved)return
   $('allowSetup').disabled=$('denySetup').disabled=true
   try{
     await api('setupDecision',{ref:s.ref,tag:s.tag,approve:id==='allowSetup'})
     show('setupConfirm',false)
   }catch{error()}finally{$('allowSetup').disabled=$('denySetup').disabled=false}
 }
 $('downloadInbox').onclick=async()=>{
   const token=ticket,expected=info?.inbox,button=$('downloadInbox')
   if(!token||!info?.device?.registered||!expected||button.disabled)return
   button.disabled=true
   const progress=$('downloadNote')
   progress.textContent=t('Verifying package…','파일을 확인하는 중…')
   try{
     const res=await fetch('/join',{method:'POST',redirect:'error',headers:{
       'Content-Type':'application/json',Authorization:'Bearer '+token
     },body:JSON.stringify({action:'downloadInbox'}),signal:AbortSignal.timeout(20000)})
     const setup=!!info?.desktop,type=setup?'application/octet-stream':'application/zip'
     const name=setup?res.headers.get('content-disposition')?.match(/^attachment; filename="(ShareS-Inbox-Setup-[a-f0-9]{32}\.exe)"$/)?.[1]:'ShareS-Inbox-1.9.0.zip'
     if(!res.ok||!name||res.headers.get('content-type')!==type)throw Error()
     const bytes=await res.arrayBuffer()
     const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
       n=>n.toString(16).padStart(2,'0')).join('')
     if(hash!==expected||ticket!==token||info?.inbox!==hash)throw Error()
     const a=document.createElement('a')
     const url=URL.createObjectURL(new Blob([bytes],{type}))
     a.href=url;a.download=name
     document.body.append(a);a.click();a.remove()
     setTimeout(()=>URL.revokeObjectURL(url),60000)
     progress.textContent=setup?t('Run the downloaded installer. Keep this tab open.','다운로드한 설치 파일을 실행하세요. 이 탭은 열어 두세요.'):t('Checksum verified. Check your downloads.','파일 확인 완료 · 다운로드 목록에서 ZIP을 확인하세요.')
   }catch{
     if(token===ticket)progress.textContent=t('Download unavailable. Check your connection.','내려받을 수 없습니다. 연결 상태를 확인하세요.')
   }finally{button.disabled=false}
 }
 const labPolicy='browser-projects-v1'
 function displayLab(row){
   const enabled=row.lab?.enabled
   const visible=row.lab?.policy===labPolicy
   show('labCard',visible)
   if(!visible)return
   show('labAllow',!enabled);show('labOff',enabled)
   show('labDescription',!enabled)
   $('labTitle').textContent=enabled?t('Device approval active','기기 자동 실행 켜짐'):t('One approval for this device','프로젝트가 바뀌어도 한 번만 승인')
   const jobs=[[t('Moru','주문 웹앱'),row.cafe?.job],[t('Dispatch','배차'),row.dispatch?.job],[t('Checkout','가격 계산'),row.checkout]]
   $('labSummary').textContent=jobs.filter(([,job])=>job).map(([name,job])=>{
     const state=job.stage==='verified'?'✓':job.stage==='waiting'?t('Waiting','대기'):
       (job.active??['first','repairing','retry','baseline'].includes(job.stage))?t('Running','실행 중'):t('Ended','종료')
     return name+' '+state
   }).join('   ·   ')
   show('labSummary',!!$('labSummary').textContent)
   $('labStatus').textContent=enabled?t('Keep this tab open. Revoke here to stop all project runs.','이 탭을 열어 두세요. 해제하면 실행 중인 프로젝트도 멈춥니다.'):
     t('Saved for this registered browser. You can revoke it here.','이 등록 브라우저에 적용됩니다. 여기서 언제든 해제할 수 있습니다.')
 }
 for(const [id,enable] of [['labAllow',true],['labOff',false]]){
   $(id).onclick=async()=>{
     const token=ticket
     if(!token||info?.lab?.policy!==labPolicy||$(id).disabled)return
     $('labAllow').disabled=$('labOff').disabled=true
     try{
       await api('labAccess',{policy:labPolicy,enable})
       if(token!==ticket)return
       if(!enable){cafeLab?.reset();dispatchLab?.reset();lab?.reset()}
       await poll(await api('status'))
     }catch{if(token===ticket)error()}
     finally{$('labAllow').disabled=$('labOff').disabled=false}
   }
 }
 const frame=typeof framePanel==='function'?framePanel({$,api,t,show}):null
 const ws=typeof workspacePanel==='function'?workspacePanel({$,api,t,show}):null
 const cafeLab=typeof cafePanel==='function'?cafePanel({$,api,t,show}):null
 const dispatchLab=typeof dispatchPanel==='function'?dispatchPanel({$,api,t,show}):null
 const lab=typeof checkoutPanel==='function'?checkoutPanel({$,api,t,show}):null
 const agent=typeof reportAgent==='function'?reportAgent({$,api,t,show}):null
 const bench=workbench({$,api,t,show,ko,stopInbox})
 $('agentListen').onclick=async()=>{
   $('agentListen').disabled=true
   try{
     if(await bench.listen(true))await poll(await api('status'))
     else $('agentHelp').textContent=t('Check your connection and try again.','연결 상태를 확인한 뒤 다시 시도하세요.')
   }finally{$('agentListen').disabled=false}
 }
 function agentNotice(row){
   const phase=row.reportStatus
   const visible=!!phase&&!row.cafe?.job&&!row.dispatch?.job&&!row.checkout&&!row.report&&$('reportPanel').hidden
   show('agentNotice',visible)
   if(!visible)return
   const disabled=phase==='disabled'
   show('agentListen',disabled)
   $('agentHeading').textContent=disabled?t('Connected · receiving is off','연결됨 · 작업 수신 꺼짐'):
     phase==='expired'?t('Report request expired','보고서 요청 만료'):t('Ready for Codex tasks','Codex 작업 수신 대기 중')
   $('agentHelp').textContent=disabled?t('Allow incoming tasks to see the report. Saving still needs approval.','아래 버튼을 누르면 대기 중인 보고서가 표시됩니다. 저장은 별도로 승인합니다.'):
     phase==='expired'?t('Ask Codex for a new report. No new pairing is needed.','메인 PC에서 다시 요청하면 여기에 표시됩니다. 기기를 다시 등록할 필요는 없습니다.'):
     t('New requests will appear here automatically.','메인 PC에서 새 작업을 보내면 이곳에 자동으로 표시됩니다.')
 }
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
   show('agentNotice',false);frame?.reset();ws?.reset();cafeLab?.reset();dispatchLab?.reset();lab?.reset();agent?.reset();endFeed();release();ticket=info=null
   reportedMode=shownSample=undefined;lastHealth=''
   show('webInstall',false);show('webInbox',false);show('webTrial',false)
   $('trialPhase').textContent=$('trialResult').textContent=''
   show('labCard',false);$('allowLab').checked=false
   $('allowAuto').checked=true;$('allowInbox').checked=false
   show('autoPanel',false);show('desktopInbox',false);$('downloadNote').textContent=''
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
   epoch++;cancelRetry()
   const registered=!!info?.device?.registered
   if(stored()){setFlag('auto',false);stopInbox()}
   const token=ticket
   reset()
   try{
     if(token&&registered&&!forget)await api('automatic',{enable:false},token).catch(()=>{})
     if(token)await api(forget?'forget':'leave',{},token)
     if(forget)clear()
     notice(t('Disconnected','연결 종료'))
   }catch{error()}finally{ending=false;reset()}
 }
 $('leave').onclick=$('reject').onclick=()=>leave()
 $('forget').onclick=()=>leave(true)
 $('erase').onclick=()=>{
   if(confirm(t('Clear the local key? Ask the host to remove the registration too.','로컬 키를 지울까요? 관리 PC에서도 등록을 해제하세요.'))){epoch++;cancelRetry();clear();reset();notice('')}
 }
 async function open(resume,auto=false){
   if(working||ending||ticket||unloading||auto&&!automatic())return
   cancelRetry()
   const version=epoch
   working=true
   try{
     const row=await api(resume?'resume':'new',{automatic:auto},resume?stored():null)
     if(version!==epoch){
       if(row.ticket)void api('leave',{},row.ticket).catch(()=>{})
       return
     }
     if(row.state==='manual'){
       setFlag('auto',false);stopInbox()
       notice(t('Reconnect manually on this device.','등록 기기로 연결을 누르세요.'));return
     }
     if(row.state){
       if(automatic())schedule(row.state)
       else notice(row.state==='paused'?t('Paused by host','관리자 연결 재개 대기 중'):t('Already connected in another tab','다른 탭에서 연결 중입니다.'))
       return
     }
     ticket=row.ticket;last=Date.now()
     if(resume&&flag('inbox'))await bench.listen(true)
     if(version!==epoch)return
     show('start',false);show('leave',true);notice('')
     if(row.pin){$('pin').textContent=row.pin;show('waiting',true)}
   }catch(e){
     if(version!==epoch)return
     if(resume&&e.status===409){
       setFlag('auto',false);stopInbox()
       notice(t('Registration unavailable. Check the host before clearing this key.','등록을 확인할 수 없습니다. 저장된 키를 지우기 전에 관리자에게 확인하세요.'))
     }else if(auto)schedule()
     else error()
   }finally{working=false}
   void poll()
 }
 $('fresh').onclick=()=>open(false)
 $('resume').onclick=()=>open(true)
 $('accept').onclick=async()=>{
   const inv=info?.invite
   if(!inv||working)return
   working=true
   try{
     const auto=inv.save&&$('allowAuto').checked,inbox=inv.save&&inv.ai&&$('allowInbox').checked
     const token=ticket
     const useLab=inv.labPolicy===labPolicy&&$('allowLab').checked
     const reply=await api('accept',{ai:inv.ai,save:inv.save,automatic:auto,...(useLab?{labPolicy}:{})})
     if(token!==ticket)return
     if(reply.credential){
       try{
         localStorage.setItem(storage,reply.credential)
         if(!setFlag('auto',auto)||!setFlag('inbox',inbox))throw Error()
         if(inbox)await bench.listen(true)
       }
       catch{await leave(true);notice(t('Browser storage required.','브라우저 저장소가 필요합니다.'))}
     }
   }catch{error()}finally{working=false;void poll()}
 }
 $('autoConnect').onchange=async()=>{
   const box=$('autoConnect'),enable=box.checked,token=ticket
   box.disabled=true
   if(!enable)setFlag('auto',false)
   try{
     await api('automatic',{enable})
     if(token===ticket&&!setFlag('auto',enable))throw Error()
   }catch{if(token===ticket){box.checked=flag('auto');error()}}
   finally{box.disabled=false}
 }
 $('autoInbox').onchange=async()=>{
   const box=$('autoInbox'),enable=box.checked
   box.disabled=true
   if(!setFlag('inbox',enable)||!await bench.listen(enable)){stopInbox();error()}
   box.disabled=false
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

 // Stream updates carry server data. Send health changes separately,
 // without opening another stream or reporting any application content.
 let lastHealth=''
 setInterval(()=>{
  if(!ws||!ticket||!feed||!info?.workspace?.allowed||ending)return
  ws.recover?.()
  const health=workspaceHealth+'-'+ws.runner
  if(health===lastHealth)return
  lastHealth=health
  void api('status',{workspaceHealth,workspaceRunner:ws.runner}).catch(()=>{lastHealth=''})
 },5000)
 async function poll(pushed){
   if(!ticket||working||ending||feed&&!pushed)return
   working=true
   const token=ticket
   try{
     const row=pushed??await api('status',{cafeFrames:cafeLab?.frameVersion,workspace24:!!ws,workspaceCharts:!!ws?.charts,workspaceCanvas:!!ws?.canvas,workspaceHealth,workspaceRunner:ws?.runner,workspaceFlow:ws?.flow,workspaceLab:!!ws?.lab,workspaceReact:ws?.react,frame25:!!frame,boarding:!!frame&&typeof boardingPass==="function"})
     if(ticket!==token)return
     info=row;last=Date.now();attempt=0;checkRelease()
     const {invite,device,call}=row
     show('waiting',!invite&&!device);show('confirm',invite);show('linked',device)
     if(invite||device)$('pin').textContent=''
     show('saveOptions',!!invite?.save)
     show('labOption',invite?.labPolicy===labPolicy)
     show('inboxOption',!!invite?.ai)
     if(invite)$('invitation').textContent=[invite.owner,invite.label,invite.save?t('Register this browser','브라우저 등록'):t('10 minutes','10분'),invite.ai?t('AI enabled','AI 사용 허용'):t('No AI','AI 미사용')].join(' · ')
     if(!device)return
     notice(device.label+' · '+device.owner+' · '+Math.ceil(row.remaining/60000)+t(' min left','분 남음'))
     show('forget',device.registered)
     show('autoPanel',device.registered)
     displayLab(row);frame?.update(row.frame);ws?.update(row.workspace)
     cafeLab?.update(row.cafe);dispatchLab?.update(row.dispatch);lab?.update(row.checkout);agent?.update(row.report,device);agentNotice(row)
     desktop(row);void webState(row)
     if(device.registered){
       if(!pushed&&!row.quick)void watch()
       if(!$('autoConnect').disabled)$('autoConnect').checked=device.auto&&flag('auto')
       show('inboxRow',!!row.work)
       if(!row.work)stopInbox()
       if(!$('autoInbox').disabled)$('autoInbox').checked=flag('inbox')
     }
     show('screenSection',!row.aiOnly&&!row.quick)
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
   }catch(e){
     if(ticket===token){
       release()
       if(e.status===409||Date.now()-last>16000){
         reset()
         if(automatic())schedule()
         else error()
       }else notice(t('Checking connection…','연결 확인 중…'))
     }
   }
   finally{working=false}
 }
 setInterval(()=>{
   if(ticket&&Date.now()-last>16000){reset();if(automatic())schedule();else error()}
   if(armedUntil&&Date.now()>=armedUntil)stop()
   void poll()
 },1600)
 addEventListener('pagehide',()=>{
   unloading=true;epoch++;cancelRetry()
   if(ticket)void api('leave').catch(()=>{})
   reset()
 })
 addEventListener('pageshow',e=>{if(e.persisted){unloading=false;if(automatic())void open(true,true)}})
 $('product').value=$('product').defaultValue=t('Moonlight Café iced latte','달빛 카페 아이스 라테')
 $('offer').value=$('offer').defaultValue=t('20% off from 2 to 5 pm','오후 2시부터 5시까지 20% 할인')
 reset()
 if(automatic())void open(true,true)
})()
