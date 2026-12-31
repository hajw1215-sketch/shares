'use strict'
const $=id=>document.getElementById(id)
const pins=['b93cb513811b4c0d402d41bc34d5bbdcfbc624ed16e8c787c3e34b55db04eda5','45ba4d7608d6aeb2d45196db301c0faa3655e135406b80ca7f3a592dd33bc071']
async function checked(b,i){
 const bytes=Uint8Array.from(atob(b.wasm),c=>c.charCodeAt(0))
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
 if(hash!==pins[i]||b.sha256!==hash)throw Error()
 const {instance}=await WebAssembly.instantiate(bytes)
 return instance.exports.quote
}
const money=x=>'$'+(x/100).toFixed(2)
async function start(){
 const {inputs,builds}=await (await fetch('../replay/run.json')).json()
 const [old,fixed]=await Promise.all(builds.map(checked))
 if(inputs.length!==8||!inputs.every((v,i)=>old(...v)===builds[0].totals[i]&&fixed(...v)===builds[1].totals[i]))throw Error()
 let qty=3,applied=false
 function draw(){
   const d=applied?Number($('discount').value):0
   $('qty').textContent=qty
   $('subtotal').textContent=money(qty*500)
   $('before').textContent=money(old(qty,500,d))
   $('after').textContent=money(fixed(qty,500,d))
   $('less').disabled=qty===1
   $('more').disabled=qty===12
   $('apply').disabled=false
   $('apply').setAttribute('aria-pressed',String(applied))
   $('app').classList.toggle('on',applied)
   $('apply').textContent=applied?'Remove coupon':'Apply coupon'
   $('note').textContent=!applied?'Apply the coupon to run both builds.':d>=qty*500?'The fix stops the total at zero.':'The original added the discount. The fix subtracts it.'
 }
 $('less').onclick=()=>{qty=Math.max(1,qty-1);draw()}
 $('more').onclick=()=>{qty=Math.min(12,qty+1);draw()}
 $('apply').onclick=()=>{applied=!applied;draw()}
 $('discount').onchange=()=>{applied=true;draw()}
 draw()
}
start().catch(()=>{$('note').textContent='Build verification failed. Reload to try again.'})
