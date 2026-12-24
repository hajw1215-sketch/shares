const delay=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms))
async function verify(){
  const checks:boolean[]=[]
  checks.push(el('menu').children.length===3,btn('pay').disabled,btn('add-tea').disabled)
  await delay(350)
  btn('add-latte').click()
  btn('plus-latte').click()
  btn('add-bread').click()
  checks.push(el('count').textContent==='3')
  await delay(300)
  btn('coupon').click()
  checks.push(el('coupon').getAttribute('aria-pressed')==='true')
  await delay(350)
  const total=Number(el('total').textContent?.replace(/[^0-9]/g,''))
  checks.push(total===11000)
  const width=innerWidth,content=document.documentElement.scrollWidth
  const button=btn('pay'),box=button.getBoundingClientRect()
  const center=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)
  checks.push(content<=width,box.width>=120&&box.height>=40&&center===button)
  btn('minus-latte').click()
  checks.push(el('count').textContent==='2'&&amount(products,cart,coupon)===6500)
  await delay(300)
  button.click()
  await transaction
  checks.push(outcome.placed,outcome.duplicate,outcome.receipt&&el('notice').dataset.state==='ok')
  await delay(450)
  channel.postMessage({result:{width,content,total,checks}})
}
