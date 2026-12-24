let products:Product[]=[],cart:Cart={},coupon=false,busy=false,seq=0,order=0
const el=(id:string)=>document.getElementById(id)!
const btn=(id:string)=>el(id) as HTMLButtonElement
const money=(value:number)=>'₩'+value.toLocaleString('en-US')
const pending=new Map<number,(reply:any)=>void>()
let channel:MessagePort
function api(payload:object):Promise<any>{
  const call=++seq
  return new Promise(resolve=>{
    pending.set(call,resolve)
    channel.postMessage({call,payload})
  })
}
function update(){
  const count=Object.values(cart).reduce((x,y)=>x+y,0)
  el('count').textContent=String(count)
  el('total').textContent=money(amount(products,cart,coupon))
  el('bag').replaceChildren()
  if(!count)el('bag').textContent='Pick something from the menu.'
  for(const p of products){
    const qty=cart[p.id]
    if(!qty)continue
    const line=document.createElement('div')
    line.className='item'
    const label=document.createElement('span')
    label.textContent=p.name
    line.append(label)
    for(const step of [-1,1]){
      if(step===1)line.append(document.createTextNode(String(qty)))
      const b=document.createElement('button')
      b.textContent=step===1?'+':'−'
      b.id=(step===1?'plus-':'minus-')+p.id
      b.setAttribute('aria-label',(step===1?'Add ':'Remove ')+p.name)
      b.onclick=()=>change(p.id,step)
      line.append(b)
    }
    el('bag').append(line)
  }
  el('coupon').setAttribute('aria-pressed',String(coupon))
  el('coupon').textContent=coupon?'✓ ₩1,000 coupon applied':'Apply ₩1,000 coupon'
  btn('pay').disabled=!count||busy
}
function change(id:string,step:number){
  if(busy)return
  cart[id]=Math.min(9,(cart[id]||0)+step)
  if(!cart[id])delete cart[id]
  update()
}
el('coupon').onclick=()=>{if(!busy){coupon=!coupon;update()}}
let outcome={placed:false,duplicate:false,receipt:false}
async function checkout(test:boolean){
  if(busy||btn('pay').disabled)return
  busy=true;update()
  const key='order-'+(++order)
  const total=amount(products,cart,coupon)
  const payload={op:'place',cart,coupon,total,key}
  const saved=await api(payload)
  const again=test?await api(payload):saved
  const lookup=await api({op:'receipt',key})
  outcome={placed:saved.total===total,duplicate:!!saved.number&&saved.number===again.number,
    receipt:lookup.total===total&&lookup.number===saved.number}
  busy=false
  const success=outcome.placed&&outcome.receipt
  el('notice').dataset.state=success?'ok':'error'
  el('notice').textContent=success?'Order #'+saved.number+' · '+money(total)+' · Confirmed':'Order rejected · Try again'
  if(success){cart={};coupon=false}
  update()
}
let transaction:Promise<void>|undefined
let automated=false
el('pay').onclick=()=>{transaction=checkout(automated)}
async function boot(port:MessagePort,test:boolean){
  channel=port;automated=test
  port.onmessage=e=>{
    const resolve=pending.get(e.data.call)
    if(resolve){pending.delete(e.data.call);resolve(e.data.reply)}
  }
  products=(await api({op:'menu'})).menu
  for(const p of products){
    const row=document.createElement('div')
    row.className='product'
    const art=document.createElement('div')
    art.className='art'
    const text=document.createElement('div'),name=document.createElement('b'),price=document.createElement('div')
    name.textContent=p.name;price.textContent=money(p.price);price.className='price'
    text.append(name,price)
    const b=document.createElement('button')
    b.id='add-'+p.id;b.disabled=!p.available;b.textContent=p.available?'+ Add':'Sold out'
    b.onclick=()=>change(p.id,1)
    row.append(art,text,b);el('menu').append(row)
  }
  update()
  if(test)await verify()
}
addEventListener('message',event=>{
  if(event.source===parent&&event.ports.length===1)
    void boot(event.ports[0],event.data==='test').catch(()=>channel.postMessage({error:true}))
},{once:true})
