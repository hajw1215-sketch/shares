'use strict'
function workbench({$,api,t,show,ko,stopInbox}){
 let shownId,receivingHost=false,hostBusy=false,hostBlob,revision=0
 function wipeHost(){
   revision++
   if(hostBlob)URL.revokeObjectURL(hostBlob)
   hostBlob=null;shownId=null
   $('hostSave').removeAttribute('href')
   $('hostArt').removeAttribute('src')
   $('hostText').textContent=''
   show('hostResult',false)
 }
 function reflectHost(enabled){
   receivingHost=enabled
   $('listenHost').setAttribute('aria-pressed',String(enabled))
   $('listenHost').textContent=enabled?t('Stop receiving','작업 수신 중지'):t('Allow incoming tasks','이 탭에서 작업 받기')
   if(!enabled){wipeHost();show('hostPreview',false);$('hostPreview').width=1080;$('hostPhase').textContent=''}
 }
 async function listen(enable){
   if(!enable)stopInbox?.()
   hostBusy=true;$('listenHost').disabled=true
   if(!enable)reflectHost(false)
   const reply=await run('display',{enable})
   if(reply)reflectHost(enable)
   else if(!enable)$('hostPhase').textContent=t('Unable to stop. Disconnect now.','중지 요청 실패 · 연결을 종료하세요.')
   hostBusy=false;$('listenHost').disabled=false
   return !!reply
 }
 $('listenHost').onclick=()=>listen(!receivingHost)
 async function hostOutput(data){
   if(hostBusy)return
   if(!data.display&&receivingHost)reflectHost(false)
   if(!receivingHost)return
   const jobs=data.jobs.filter(j=>j.host)
   const phase=text=>{$('hostPhase').textContent=text}
   if(shownId&&!jobs.some(j=>j.id===shownId))wipeHost()
   const j=jobs.filter(j=>j.state==='done'&&!j.shown).at(-1)??jobs.find(j=>j.state==='done')
   const active=jobs.find(j=>j.state==='running'||j.state==='queued')
   const preview=jobs.find(job=>job.preview)?.preview
   show('hostPreview',!!preview)
   if(preview){
     drawHostPoster($('hostPreview'),preview)
     phase(t('Drawing poster · ','포스터 제작 중 · ')+preview.step+' / 4')
   }else if(active)phase(t('Host working · ','메인 PC 작업 중 · ')+active.mode)
   else if(!jobs.length)phase(t('Ready to receive','메인 PC 작업 대기 중'))
   else phase(states[jobs[0].state])
   if(!j||shownId===j.id&&j.shown)return
   hostBusy=true
   try{
     const n=revision
     const result=await run('result',{id:j.id})
     if(!result||n!==revision||!receivingHost)return
     wipeHost()
     const next=revision
     let blob
     if(result.poster||result.shapes||result.landscape){
       const c=document.createElement('canvas')
       if(result.poster)drawHostPoster(c,result.poster)
       else if(result.shapes)paintArt(c,result.shapes)
       else paintLandscape(c,result.landscape)
       blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'))
     }else if(result.text)blob=new Blob([result.text],{type:'text/plain;charset=utf-8'})
     else throw Error()
     if(next!==revision||!receivingHost)return
     hostBlob=URL.createObjectURL(blob)
     $('hostSave').href=hostBlob
     $('hostSave').download='ShareS-'+j.mode+(result.text?'.txt':'.png')
     $('hostText').textContent=result.text||''
     if(!result.text){$('hostArt').src=hostBlob;await $('hostArt').decode()}
     if(next!==revision||!receivingHost)return
     show('hostArt',!result.text);show('hostResult',true)
     await new Promise(requestAnimationFrame)
     if(next!==revision||!receivingHost)return
     shownId=j.id
     if(!j.shown)await run('shown',{id:j.id})
   }catch{phase(t('Could not display result','결과 표시 실패'))}
   finally{hostBusy=false}
 }
 let state,mode='chat',history=[],selected,blob,session=0,latest=0,providerKey='',peerKey='',waiting
 const prompt=$('prompt'),choose=$('provider'),tasks=$('tasks')
 const msg=text=>{$('jobNote').textContent=text}
 const fail=()=>msg(t('Check the host and your input, then retry. Two active tasks per device, 1.5 seconds between submissions.','호스트와 입력을 확인하세요. 기기당 진행 중인 작업은 2개까지이며 요청 간격은 1.5초입니다.'))
 const button=(text,click)=>{
   const b=document.createElement('button')
   b.textContent=text;b.onclick=click
   return b
 }
 const renderChat=()=>{
   $('thread').replaceChildren(...history.map((s,i)=>{
     const line=document.createElement('p')
     line.textContent=(i%2?'AI · ':t('You · ','나 · '))+s
     return line
   }))
 }
 function clearChat(){
   history=[];waiting=null;renderChat()
 }
 function clearOutput(){
   latest++;selected=null;show('outputCard',false)
   if(blob)URL.revokeObjectURL(blob)
   $('outputImage').removeAttribute('src')
   $('exportJob').removeAttribute('href')
   $('outputText').textContent=''
 }
 function setMode(next,keep=false){
   mode=next
   clearOutput()
   const image=mode==='image',chat=mode==='chat'
   const prior=choose.value
   const providers=state.providers.filter(p=>!!p.image===image)
   choose.replaceChildren(...providers.map(p=>new Option(p.id+' · '+p.model,p.id)))
   if(keep&&providers.some(p=>p.id===prior))choose.value=prior
   for(const b of $('tools').children){
     b.disabled=!state.providers.some(p=>!!p.image===(b.dataset.mode==='image'))
     b.setAttribute('aria-pressed',String(b.dataset.mode===mode))
   }
   show('docOps',!chat&&!image);show('loadDoc',!chat&&!image)
   show('langBox',!image);show('clearThread',chat);show('thread',chat)
   $('sourceDoc').value=''
   prompt.value=''
   prompt.maxLength=image?380:chat?1200:4000
   prompt.placeholder=image?'A blue coffee cup in warm sunlight':chat?t('Ask your host AI…','메인 PC의 AI에게 질문하세요…'):t('Paste notes or open a text file…','내용을 붙여 넣거나 텍스트 파일을 여세요…')
   providerChange()
 }
 function providerChange(){
   clearChat();$('consent').checked=false
   show('cloudNote',choose.value==='openai')
   $('scope').textContent=(mode==='image'?t('Landscape uses an AI palette and sun placement. Vector draws simple shapes. ','Landscape는 AI가 산과 호수의 색과 해 위치를 정합니다. Vector는 도형을 직접 그립니다. '):mode==='chat'?t('Last two turns included. ','최근 대화 두 쌍을 포함합니다. '):'')+
     t('Sent via the host. Omit sensitive data. Check the result before use.','메인 PC로 전송됩니다. 민감한 정보는 제외하고 결과를 검토하세요.')
 }
 choose.onchange=providerChange
 $('clearThread').onclick=()=>{clearChat();clearOutput();prompt.value=''}
 for(const b of $('tools').children)b.onclick=()=>setMode(b.dataset.mode)
 $('sourceDoc').onchange=async()=>{
   const f=$('sourceDoc').files[0]
   if(!f)return
   prompt.value=''
   try{
     if(f.size>16000||!/[.](txt|md)$/i.test(f.name))throw Error()
     const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
     if(text.length>4000||text.includes('\0'))throw Error()
     if(f===$('sourceDoc').files[0])prompt.value=text
     msg('')
   }catch{msg(t('Choose UTF-8 TXT or MD up to 4,000 characters.','UTF-8 TXT 또는 MD 파일을 4,000자 이내로 선택하세요.'))}
 }
 $('outLang').value=ko?'ko':'en'
 async function run(action,data){
   const stamp=session
   try{
     const reply=await api(action,data)
     if(stamp===session)return reply
   }catch{if(stamp===session)fail()}
 }
 $('runJob').onclick=async()=>{
   const input=prompt.value.trim(),provider=choose.value,consent=$('consent').checked
   const kind=mode==='summary'?$('operation').value:mode
   if(!input)return prompt.focus()
   if(provider==='openai'&&!consent)return $('consent').focus()
   if(kind==='chat'&&waiting)return msg(t('Wait for your reply or start a new chat.','답변을 기다리거나 새 대화를 시작하세요.'))
   $('runJob').disabled=true
   const thread=history
   const reply=await run('submit',{mode:kind,input,provider,consent,lang:$('outLang').value,history:kind==='chat'?history:[]})
   $('runJob').disabled=false
   $('consent').checked=false
   if(!reply)return
   if(thread===history){
     if(kind==='chat'){waiting={id:reply.id,input};prompt.value=''}
     clearOutput();selected=reply.id;msg(t('Sent to the host','메인 PC로 전송 완료'))
   }
 }
 $('receive').onchange=()=>run('receive',{enable:$('receive').checked})
 function shareOptions(){
   const j=state.jobs.find(j=>j.id===selected)
   show('sendTo',!!j&&!j.from&&j.state==='done'&&state.peers.length>0)
 }
 $('sendResult').onclick=async()=>{
   const sel=$('recipient'),id=selected
   if(!sel.value||!confirm(t('Send a copy of this result to ','이 결과 사본을 보낼 기기 · ')+sel.selectedOptions[0].text+'?'))return
   if(await run('send',{id,peer:sel.value}))msg(t('Result sent','결과를 보냈습니다.'))
 }
 async function open(j){
   clearOutput()
   const n=latest
   selected=j.id
   const result=await run('result',{id:j.id})
   if(!result||n!==latest)return
   if(result.shapes||result.landscape){
     const canvas=document.createElement('canvas')
     if(result.landscape)paintLandscape(canvas,result.landscape)
     else paintArt(canvas,result.shapes)
     result.png=canvas.toDataURL().split(',')[1]
   }
   const img=!!result.png
   blob=URL.createObjectURL(img?new Blob([Uint8Array.from(atob(result.png),s=>s.charCodeAt(0))],{type:'image/png'}):
     new Blob([result.text],{type:'text/plain;charset=utf-8'}))
   if(img)$('outputImage').src=blob
   else $('outputText').textContent=result.text
   if(waiting?.id===j.id){
     history=[...history,waiting.input,result.text.slice(0,1200)].slice(-4)
     waiting=null;renderChat()
   }
   $('exportJob').href=blob
   $('exportJob').download='ShareS-'+j.mode+(img?'.png':'.txt')
   show('outputImage',img);show('outputCard',true);shareOptions()
   msg((j.from?t('Received from ','보낸 기기 · ')+j.from:j.provider)+' · '+j.mode)
 }
 const states={queued:t('Waiting','대기'),running:t('Running','실행 중'),done:t('Ready','완료'),failed:t('Failed','실패'),cancelled:t('Cancelled','취소')}
 function update(data){
   if(!data?.providers?.length){if(state)reset();return}
   state=data;show('bench',true)
   show('hostBoard',true);void hostOutput(data)
   const key=JSON.stringify(data.providers)
   if(key!==providerKey){providerKey=key;setMode(data.providers.some(p=>!p.image)?'chat':'image')}
   $('receive').checked=data.receiving
   const peers=JSON.stringify(data.peers)
   if(peers!==peerKey){
     peerKey=peers
     $('recipient').replaceChildren(...data.peers.map(p=>new Option(p.label+' · '+p.id.slice(0,5),p.id)))
   }
   shareOptions()
   if(selected&&!data.jobs.some(j=>j.id===selected)&&!$('outputCard').hidden)clearOutput()
   tasks.replaceChildren(...data.jobs.filter(j=>!j.host).map(j=>{
     const row=document.createElement('div')
     row.className='taskLine'
     const title=document.createElement('span')
     title.textContent=(j.from?'↳ '+j.from+' · ':'')+j.mode+' · '+states[j.state]+(j.position?' #'+j.position:' · '+(j.elapsed/1000).toFixed(1)+'s')
     row.append(title)
     if(j.state==='done'){
       row.append(button(t('Open','열기'),()=>open(j)))
       if((selected===j.id&&$('outputCard').hidden||waiting?.id===j.id)&&!j.from&&!windowBusy) {
         windowBusy=true
         void open(j).finally(()=>{windowBusy=false})
       }
     }
     const pending=['queued','running'].includes(j.state)
     if(!pending&&j.state!=='done'){
       if(waiting?.id===j.id)waiting=null
       if(selected===j.id){clearOutput();msg(j.state==='failed'?t('Task failed. Check model availability and context size.','작업 실패 · 모델과 입력 길이를 확인하세요.'):states.cancelled)}
     }
     row.append(button(pending?t('Cancel','취소'):t('Delete','삭제'),()=>run(pending?'cancel':'delete',{id:j.id})))
     return row
   }))
 }
 let windowBusy=false
 function reset(){
   reflectHost(false);show('hostBoard',false)
   session++;state=null;peerKey=providerKey='';clearChat();clearOutput();msg('')
   show('bench',false);prompt.value='';$('sourceDoc').value=''
   tasks.replaceChildren();$('recipient').replaceChildren();choose.replaceChildren()
 }
 return {update,reset,listen}
}
