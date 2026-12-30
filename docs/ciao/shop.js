'use strict'
;(()=>{
const $=id=>document.getElementById(id)
const flavors=[
 ['피스타치오','Pistachio',5500,1],['생딸기','Strawberry',5000,1],['다크 초콜릿','Dark chocolate',5000,1],
 ['레몬 소르베','Lemon sorbet',4500,2],['초코칩 밀크','Choco milk',5000,1],['블루베리','Blueberry',5000,2]]
let en=!navigator.language.startsWith('ko'),filter=0,take=0,bag=[],coupon=false,option,timeout
const t=(ko,english)=>en?english:ko,kind=n=>n?t('포장','Takeout'):t('매장','Dine in')
const money=n=>'₩'+n.toLocaleString('en-US'),name=i=>flavors[i][+en]
const size=k=>k?t('더블','Double'):t('싱글','Single'),cup=k=>k?t('와플 콘','Waffle cone'):t('컵','Cup')
const desc=o=>size(o.s)+' · '+cup(o.c),price=o=>flavors[o.i][2]+o.s*2500+o.c*500
const units=()=>bag.reduce((n,o)=>n+o.n,0)
const total=()=>quote(1,bag.reduce((v,o)=>v+quote(o.n,price(o),0),0),coupon?1000:0)
const pic=i=>'<div aria-hidden="true" class="pic" style="background-position:'+(i%3*50)+'% '+(i>=3?100:0)+'%"></div>'
const step=(id,o)=>'<div class="step"><button aria-label="'+t('수량 줄이기','Decrease')+'" data-op="minus" data-i="'+id+'">−</button><span>'+o.n+'</span><button aria-label="'+t('수량 늘리기','Increase')+'" data-op="plus" data-i="'+id+'" '+(units()+(id===-1?o.n:0)>=50?'disabled':'')+'>+</button></div>'
const segment=(action,index,labels)=>labels.map((label,i)=>'<button data-op="'+action+'" data-i="'+i+'" aria-pressed="'+(i===index)+'">'+label+'</button>').join('')
const mobile=()=>matchMedia('(max-width:980px)').matches
const modal=$('modal')
function network(){
 $('online').textContent=navigator.onLine?t('온라인','Online'):t('오프라인','Offline')
 $('online').className=navigator.onLine?'':'local'
}
addEventListener('online',network)
addEventListener('offline',network)
function page(){
 network()
 document.documentElement.lang=en?'en':'ko'
 $('heading').textContent=t('오늘의 젤라토','Today’s gelato')
 $('lang').textContent=t('English','한국어')
 $('history').textContent=t('주문 현황','Orders')
 $('filters').innerHTML=segment('filter',filter,[t('전체','All'),t('젤라토','Gelato'),t('소르베','Sorbet')])
 $('items').innerHTML=flavors.map((f,i)=>!filter||f[3]===filter?'<button class="product" data-op="item" data-i="'+i+'"><div class="shot">'+pic(i)+'</div><div class="price"><div><b>'+name(i)+'</b><span>'+money(f[2])+'</span></div><i class="plus" aria-hidden="true">+</i></div></button>':'').join('')
 cart()
}
function cart(){
 const count=units()
 if(!count)coupon=false
 $('bag').innerHTML=(mobile()?'<button data-op="back" aria-label="'+t('메뉴로','Back to menu')+'">←　</button>':'')+t('내 주문','Your order')+' <em>'+count+'</em>'
 $('clear').textContent=t('비우기','Clear')
 $('clear').disabled=!count
 $('service').innerHTML=segment('take',take,[kind(0),kind(1)])
 $('lines').innerHTML=bag.map((o,i)=>'<div class="line">'+pic(o.i)+'<div class="info"><div class="between"><b>'+name(o.i)+'</b><button class="icon" data-op="remove" data-i="'+i+'" aria-label="'+t('삭제','Remove')+'">×</button></div><small>'+desc(o)+'</small><div class="between">'+step(i,o)+'<b>'+money(price(o)*o.n)+'</b></div></div></div>').join('')||
 '<div class="empty"><svg viewBox="0 0 106 110" aria-hidden="true"><g transform="rotate(-9 53 55)"><path fill="#ffe49a" d="M27 49h49l-21 52a4 4 0 0 1-7 0Z"/><path d="m39 75 19-25m-11 43 23-31m-6 19-23-26m15 39L33 65" stroke-width="2"/><path fill="#ffb6c6" d="M21 44C19 3 83 2 82 44Q92 63 68 55Q58 65 51 55Q40 64 32 55Q9 60 21 44Z"/><path d="M39 34v3m24-3v3m-17 4q5 6 11 0M88 13v13m-6-6h13M7 66v9m-4-4h9"/></g></svg><b>'+t('좋아하는 맛을 골라보세요','Pick a flavor to get started')+'</b></div>'
 $('coupon').disabled=!count
 $('coupon').setAttribute('aria-pressed',String(coupon))
 $('coupon').innerHTML='<span>'+t('첫 스쿱 할인','Scoop offer')+'　−₩1,000</span><b>'+(coupon?t('✓ 적용됨','✓ Applied'):t('적용','Apply'))+'</b>'
 $('amount').innerHTML='<span>'+t('합계','Total')+'</span><strong>'+money(total())+'</strong>'
 $('checkout').disabled=!count
 $('checkout').textContent=t('주문 확인','Review order')+'　→'
 $('openBag').innerHTML='<span>'+t('내 주문','Your order')+' ('+count+')</span><span>'+money(total())+'　→</span>'
 $('demo').textContent=t('체험용 키오스크 · 실제 결제 없음','Demo kiosk · No real payment')
}
function show(title,body){
 modal.innerHTML='<div class="between"><h2 id="ttl">'+title+'</h2><button class="close" aria-label="'+t('닫기','Close')+'" data-op="close">×</button></div>'+body
 if(!modal.open)modal.showModal()
}
function choose(){
 const o=option
 show(name(o.i),pic(o.i)+'<h3>'+t('크기','Size')+'</h3><div class="segment">'+segment('s',o.s,[size(0),size(1)+' +₩2,500'])+'</div><h3>'+t('용기','Serving')+'</h3><div class="segment">'+segment('c',o.c,[cup(0),cup(1)+' +₩500'])+'</div><div class="between"><b>'+t('수량','Quantity')+'</b>'+step(-1,o)+'</div><button class="blue" data-op="add">'+money(price(o)*o.n)+'　'+t('담기','Add to order')+'</button>')
}
const key='ciao.orders.v1'
let cached=[],volatile=false
function records(){
 if(volatile)return cached
 try{
   const rows=JSON.parse(localStorage.getItem(key)||'[]')
   if(!Array.isArray(rows))return []
   return rows.filter(r=>r&&Number.isInteger(r.id)&&r.id>0&&r.id<1000&&typeof r.done==='boolean'&&Number.isInteger(r.amount)&&Array.isArray(r.bag)&&r.bag.length<=50&&r.bag.every(o=>o&&Number.isInteger(o.i)&&o.i>=0&&o.i<6&&Number.isInteger(o.n)&&o.n>0&&o.n<=50))
 }catch{volatile=true;return cached}
}
function write(rows){
 cached=rows.slice(0,50)
 try{localStorage.setItem(key,JSON.stringify(cached))}catch{volatile=true}
}
const num=id=>String(id).padStart(3,'0')
function board(){
 const rows=records()
 show(t('주문 현황','Orders'),'<p><small>'+t('이 기기의 체험 주문 · 최대 50건','Demo orders on this device · up to 50')+'</small></p>'+
 (rows.map(r=>'<div class="order"><div class="between"><b>#'+num(r.id)+' · '+kind(r.take)+'</b>'+money(r.amount)+'</div>'+r.bag.map(o=>name(o.i)+' × '+o.n+' · '+desc(o)).join('<br>')+'<br>'+(r.done?'✓ '+t('제조 완료','Ready'):'<button data-op="ready" data-i="'+r.id+'">'+t('제조 완료로 변경','Mark ready')+' →</button>')+'</div>').join('')||'<p class="summary">'+t('아직 주문이 없습니다.','No orders yet.')+'</p>'))
}
function review(){
 show(t('주문 확인','Review order'),'<p>'+kind(take)+'</p><div class="summary">'+bag.map(o=>'<div class="between"><b>'+name(o.i)+' × '+o.n+'</b>'+money(price(o)*o.n)+'</div><small>'+desc(o)+'</small>').join('')+(coupon?'<div class="between">'+t('할인','Discount')+'<b>−₩1,000</b></div>':'')+'</div><p>'+t('체험 주문입니다. 실제로 결제되거나 매장에 전송되지 않습니다.','This is a demo. No payment or order will be sent to a store.')+'</p><button class="blue" data-op="confirm">'+money(total())+'　'+t('체험 주문하기','Place demo order')+'</button>')
}
function reset(){
 modal.close();bag=[];coupon=false;take=filter=0;option=null
 document.body.classList.remove('bag');window.scrollTo(0,0);page()
}
function confirmOrder(){
 if(!units())return
 const rows=records(),id=(rows[0]?.id||0)%999+1
 write([{id,bag,amount:total(),take,done:false},...rows])
 reset()
 show(t('주문 접수 완료','Order received'),'<div class="ticket"><p>'+t('대기 번호','Pick-up number')+'</p><strong>'+num(id)+'</strong><p>'+t('체험 주문 · 결제되지 않았습니다','Demo order · No payment taken')+'</p><button class="blue" data-op="new">'+t('처음으로','Start over')+'</button></div>')
 idle(18000)
}
function idle(delay=120000){clearTimeout(timeout);timeout=setTimeout(reset,delay)}
document.addEventListener('pointerdown',()=>idle())
document.addEventListener('keydown',()=>idle())
document.addEventListener('click',e=>{
 const b=e.target.closest('button[data-op]')
 if(!b)return
 const op=b.dataset.op,i=Number(b.dataset.i)
 if(op==='filter'){filter=i;page()}
 if(op==='take'){take=i;cart()}
 if(op==='back')document.body.classList.remove('bag')
 if(op==='new')reset()
 if(op==='close')modal.close()
 if(op==='item'){
   if(units()>=50){show(t('최대 50개까지 주문할 수 있어요','50 items per order'),'');return}
   option={i,s:0,c:0,n:1};choose()
 }
 if(op==='s'||op==='c'){option[op]=i;choose()}
 if(op==='minus'||op==='plus'){
   const o=i===-1?option:bag[i]
   if(op==='plus'&&units()+(i===-1?o.n:0)<50)o.n++
   if(op==='minus'){if(o.n>1)o.n--;else if(i>=0)bag.splice(i,1)}
   if(i===-1)choose();else cart()
 }
 if(op==='remove'){bag.splice(i,1);cart()}
 if(op==='add'&&option){
   const same=bag.find(o=>o.i===option.i&&o.c===option.c&&o.s===option.s)
   if(same)same.n+=option.n;else bag.push(option)
   option=null;modal.close();cart()
 }
 if(op==='confirm')confirmOrder()
 if(op==='ready'){write(records().map(r=>r.id===i?{...r,done:true}:r));board()}
})
$('coupon').onclick=()=>{coupon=!coupon;cart()}
$('lang').onclick=()=>{en=!en;page()}
$('openBag').onclick=()=>{document.body.classList.add('bag');cart()}
$('history').onclick=board
$('checkout').onclick=review
$('clear').onclick=()=>{bag=[];cart()}
$('expand').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{show(t('전체 화면','Full screen'),t('브라우저의 전체 화면 기능을 이용하세요.','Use the browser’s full-screen command.'))}}
window.addEventListener('resize',cart)
window.addEventListener('storage',e=>{if(e.key===key&&modal.open&&$('ttl')?.textContent===t('주문 현황','Orders'))board()})
page()
// A checkout holds the current UI. Refresh only after the order or inactivity timeout.
if(('https:'===location.protocol||location.hostname==='127.0.0.1')&&'serviceWorker' in navigator){
 let last=Date.now(),reload=false,swapping=false,reg
 const touched=()=>{last=Date.now()}
 for(const name of ['pointerdown','keydown','input'])addEventListener(name,touched,true)
 const safe=()=>!bag.length&&!modal.open&&!document.body.classList.contains('bag')&&Date.now()-last>8000
 function apply(){
   if(swapping||!safe())return
   if(reload){swapping=true;location.reload();return}
   reg?.waiting?.postMessage('activate-when-idle')
 }
 let controller=navigator.serviceWorker.controller
 navigator.serviceWorker.addEventListener('controllerchange',()=>{
   if(controller)reload=true
   controller=navigator.serviceWorker.controller
   apply()
 })
 navigator.serviceWorker.register('./offline.js',{scope:'./',updateViaCache:'none'}).then(r=>{
   reg=r
   const check=()=>{if(navigator.onLine)reg.update().catch(()=>{})}
   addEventListener('online',check)
   setInterval(check,60000)
   setInterval(apply,1500)
 }).catch(()=>{})
}
})()
