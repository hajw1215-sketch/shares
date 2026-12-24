'use strict'
const el=id=>document.getElementById(id)
const ko=location.search==='?ko',t=(en,kr)=>ko?kr:en
document.documentElement.lang=ko?'ko':'en'
const passes=t(['First build','Repaired build','Stress test'],['첫 빌드','수정 빌드','추가 검증'])
const steps=t(['Build 3 source files','Test on laptop','Repair the policy','Retest on laptop','Stress test','Compare both results'],
  ['소스 파일 3개 빌드','노트북에서 첫 실행','메인 PC에서 코드 수정','노트북에서 재실행','대규모 배차 검사','양쪽 결과 대조'])
const stages=['building','first','repairing','retry','stress','checking','verified']
const headlines=t(['Compiling the dispatch planner','Testing 96 schedules on the laptop','95 failures. Repairing two rules.','Retesting the corrected build','Checking 4,096 more schedules','Verifying the result on the host','4,096 schedules verified on both PCs'],
  ['배차 최적화 프로젝트 빌드 중','노트북에서 배차표 96건 검사 중','95건 실패 감지 · 규칙 두 개 수정 중','노트북에서 수정본 재검사 중','새 배차표 4,096건 추가 검사 중','메인 PC에서 검증 결과 대조 중','두 PC에서 배차표 4,096건 검증 완료'])
for(let i=0;i<steps.length;i++){
  const li=document.createElement('li')
  li.append(document.createElement('b'),document.createTextNode(steps[i]),document.createElement('i'))
  el('steps').append(li)
}
passes.forEach((v,i)=>el('name'+i).textContent=v)
let baseline,latest
function draw({connected,granted,state}){
  if(location.hash==='#next'){
    baseline??=state?.events[0][1]??0
    if(state?.events[0][1]===baseline)state=null
  }
  const phase=stages.indexOf(state?.stage)
  const at=name=>state?.events.find(e=>e[0]===name)?.[1]
  const start=at('building'),end=at('verified')
  latest={start,end:end??(phase<0?state?.events.at(-1)?.[1]:null)}
  el('live').textContent=connected?'LAPTOP ONLINE':'LAPTOP OFFLINE'
  el('scope').textContent=granted?t('Project approval saved   /   Repeat runs enabled','배차 프로젝트 승인 저장됨   /   반복 실행 허용'):t('Awaiting project approval','프로젝트 승인 대기')
  el('headline').textContent=headlines[phase]??(state&&state.stage!=='waiting'?t('Run stopped','실행 중단'):t('Ready for the next dispatch build','배차 프로젝트 실행 대기'))
  Array.from(el('steps').children).forEach((li,i)=>{
    li.className=phase>i?'done':phase===i?'current':''
    li.firstChild.textContent=phase>i?'✓':String(i+1)
    li.lastChild.textContent=phase>i?((at(stages[i+1])-at(stages[i]))/1000).toFixed(2)+' s':''
  })
  for(let i=0;i<3;i++){
    const result=state?.results[i]
    el('val'+i).textContent=result?result.passed+' / '+result.count:'—'
    el('bar'+i).style.width=result?100*result.passed/result.count+'%':'0'
  }
  const [a,b,c]=state?.results??[]
  const lines=[]
  if(state?.prior)lines.push(t('✓  Existing project approval reused','✓  최초 승인 재사용 · 추가 클릭 없음'))
  if(a)lines.push('#'+a.digest.slice(0,8)+'   '+t('Net income 95, expected 65','순수익 95, 기대값 65'))
  if(state?.method)lines.push((state.method==='local-model'?t('Local AI','로컬 AI'):t('Rule search','규칙 탐색'))+'   '+t('Subtract cost + allow exact handoff','비용 차감 + 정시 인계 허용'))
  if(b)lines.push('#'+b.digest.slice(0,8)+'   '+t('Same 96 schedules passed','같은 96건 모두 통과'))
  if(c)lines.push('✓  '+c.subsets.toLocaleString('en-US')+t(' subsets checked','개 주문 조합 검사 완료'))
  el('log').textContent=lines.join('\n')||t('One vehicle, overlapping routes.\nFind the highest net income.','차량 한 대로 겹치는 배송 주문 중\n순수익이 가장 큰 조합을 찾습니다.')
  document.body.dataset.phase=state?.stage??'ready'
}
setInterval(()=>{
  el('clock').textContent=(latest?.start?Math.max(0,((latest.end??Date.now())-latest.start)/1000):0).toFixed(1)+' s'
},100)
async function poll(){
  try{
    const res=await fetch('/run',{cache:'no-store'})
    if(!res.ok)throw Error()
    draw(await res.json())
  }catch{el('live').textContent='HOST OFFLINE'}
  setTimeout(poll,180)
}
poll()
