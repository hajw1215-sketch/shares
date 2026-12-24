'use strict'
const el=id=>document.getElementById(id)
const ko=location.search==='?ko',t=(en,kr)=>ko?kr:en
document.documentElement.lang=ko?'ko':'en'
const passes=t(['First build','Repaired build','Orders verified'],['첫 빌드','수정 빌드','영수증 확인'])
const steps=t(['Compile on laptop','Test the storefront','Repair on host','Rebuild on laptop','Repeat all checks'],
  ['노트북에서 웹앱 빌드','세 화면에서 주문 테스트','메인 PC에서 코드 수정','노트북에서 다시 빌드','수정본으로 전체 재검사'])
const stages=['build','test','repairing','rebuild','retest','verified']
const headlines=t(['Compiling the pickup shop on the laptop','Testing the cart at three screen widths','Fixing cart totals and mobile overflow','Building the revised shop on the laptop','Checking the fix at all three widths','All 36 checks passed on the laptop'],
  ['노트북에서 카페 주문 웹앱 빌드 중','화면 너비 3종에서 장바구니 검사 중','수량 계산과 모바일 화면 넘침 수정 중','노트북에서 수정한 웹앱 다시 빌드 중','세 화면에서 주문과 영수증 재검사 중','노트북에서 주문 웹앱 검사 36개 모두 통과'])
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
  const start=at('build'),end=at('verified')
  latest={start,end:end??(phase<0?state?.events.at(-1)?.[1]:null)}
  el('live').textContent=connected?'LAPTOP ONLINE':'LAPTOP OFFLINE'
  el('scope').textContent=granted?t('Project approval saved   /   Repeat runs enabled','주문 웹앱 승인 저장됨   /   반복 실행 허용'):t('Awaiting project approval','프로젝트 승인 대기')
  el('headline').textContent=headlines[phase]??(state&&state.stage!=='waiting'?t('Run stopped','실행 중단'):t('Ready for the next café build','주문 웹앱 실행 대기'))
  Array.from(el('steps').children).forEach((li,i)=>{
    li.className=phase>i?'done':phase===i?'current':''
    li.firstChild.textContent=phase>i?'✓':String(i+1)
    li.lastChild.textContent=phase>i?((at(stages[i+1])-at(stages[i]))/1000).toFixed(2)+' s':''
  })
  const [a,b]=state?.results??[]
  const lines=[]
  if(state?.prior)lines.push(t('✓  Project approval reused','✓  최초 승인 재사용 · 추가 클릭 없음'))
  const latestRow=b??a
  for(const [i,row] of [a,b,latestRow].entries()){
    const count=i===2?3:36
    const value=i===2?row?.api?.lookups:row?.screens.reduce((n,v)=>n+12-v.failed.length,0)
    el('val'+i).textContent=value!=null?value+' / '+count:'—'
    el('bar'+i).style.width=value?100*value/count+'%':'0'
  }
  const first=a?.screens[0],fixed=b?.screens[0]
  if(first){
    const money=n=>'₩'+n.toLocaleString('en-US')
    lines.push(t('Cart total    ','쿠폰 적용 금액   ')+money(first.total)+(fixed?' → '+money(fixed.total):t('  /  expected ₩11,000','  /  기대값 ₩11,000')))
    lines.push(t('Mobile width  ','모바일 콘텐츠    ')+first.content+'px'+(fixed?' → '+fixed.content+'px':t('  /  viewport 360px','  /  화면 너비 360px')))
  }
  if(state?.method)lines.push((state.method==='local-model'?t('Local AI','로컬 AI'):t('Rule search','규칙 탐색'))+'   /   quantity × price   +   min-width: 0')
  if(latestRow)lines.push([360,768,1080].map((w,k)=>{
    const screen=latestRow.screens[k]
    return w+'px  '+(screen?(12-screen.failed.length)+'/12':'…')
  }).join('    '))
  if(!first)lines.push(t('2 lattes + 1 toast − a ₩1,000 coupon','라테 두 잔 + 토스트 한 개 − 1,000원 쿠폰'))
  el('log').textContent=lines.join('\n')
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
