'use strict'
function studioDemo($,t){
 const sample={"answer": {"text": "1. Luna's Brew\n2. Moonlit Mocha\n3. Night Cafe"}, "summary": {"text": "- Moonlight Cafe opens at 8 am\n- Friday: Iced lattes 20% off from 2 pm to 5 pm\n- Menu sign must be outside before noon"}, "reply": {"text": "I like \"Moonlit Mocha\" best because it combines the essence of moonlight with the warmth of a mocha, creating a serene and inviting atmosphere for coffee lovers."}, "chat": "Suggest three short names for a coffee shop inspired by the moon. Only list the names.", "text": "Moonlight Cafe opens at 8 am. On Friday iced lattes are 20 percent off from 2 pm to 5 pm. The team must put the menu sign outside before noon.", "prompt": "Choose an elegant palette for this landscape inspired by Kyoto autumn. Sky violet, horizon pale peach, sun cream, ridges scarlet and wine red, lake midnight blue.", "landscape": {"colors": ["#8b5399", "#ffe5e5", "#f05c8b", "#e34a33", "#002b35", "#191970"], "x": 300, "y": 155}}
 const steps=[...document.querySelectorAll('[data-pick]')]
 const art=$('demoArt'),output=$('demoResult'),save=$('demoDownload')
 paintLandscape(art,sample.landscape)
 save.onclick=e=>{
   if(picked===2){e.preventDefault();showPicture(art,t('AI landscape','AI 풍경화'),'ShareS-landscape.png')}
 }
 let picked=2,phase=3,timer,key=''
 function show(){
   const stamp=[picked,phase,t('en','ko')].join('/')
   if(stamp===key)return
   key=stamp
   steps.forEach((button,i)=>{
     button.setAttribute('aria-pressed',String(i===picked))
     button.querySelector('small').textContent=i<phase?t('Ready','완료'):i===phase?t('Running…','실행 중…'):t('Queued','대기 중')
   })
   const ready=picked<phase
   $('demoDevice').textContent=steps[picked].querySelector('strong').textContent
   $('demoStage').textContent=phase===3?t('Saved example','저장된 예제'):phase+' / 3'
   $('playQueue').textContent=timer?t('Stop playback','재생 중지'):t('▶  Replay 3 tasks','▶  작업 3개 재생')
   $('demoInput').textContent=[sample.chat,sample.text,sample.prompt][picked]
   art.hidden=picked!==2||!ready
   output.hidden=!art.hidden
   output.textContent=!ready?t('Waiting for the host…','메인 PC에서 처리 중…'):picked===0?
     sample.answer.text+'\n\n'+t('Why this name?','이 이름을 고른 이유')+'\n'+sample.reply.text:sample.summary.text
   save.hidden=!ready
   save.download='ShareS-'+['chat.txt','summary.txt','landscape.png'][picked]
   save.href=picked===2?'#connect':'data:text/plain;charset=utf-8,'+encodeURIComponent(output.textContent)
 }
 function finish(i){
   clearInterval(timer);timer=null;phase=3;picked=i;show()
 }
 steps.forEach((b,i)=>b.onclick=()=>finish(i))
 $('playQueue').onclick=()=>{
   if(timer)return finish(picked)
   phase=picked=0
   timer=setInterval(()=>{
     if(++phase===3)return finish(2)
     picked=phase;show()
   },1550)
   show()
 }
 return show
}
