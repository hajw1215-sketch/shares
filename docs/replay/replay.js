'use strict'
const $=id=>document.getElementById(id)
const money=value=>'$'+(value/100).toFixed(2)
const pins=['b93cb513811b4c0d402d41bc34d5bbdcfbc624ed16e8c787c3e34b55db04eda5','45ba4d7608d6aeb2d45196db301c0faa3655e135406b80ca7f3a592dd33bc071']
async function compute(build,index,inputs){
  const bytes=Uint8Array.from(atob(build.wasm),c=>c.charCodeAt(0))
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
  if(digest!==pins[index]||digest!==build.sha256)throw Error()
  const {instance}=await WebAssembly.instantiate(bytes)
  const values=inputs.map(row=>instance.exports.quote(...row))
  if(values.some((n,i)=>n!==build.totals[i]))throw Error()
  return values
}
$('run').onclick=async()=>{
  $('run').disabled=true
  $('orders').hidden=true
  $('old').textContent=$('fixed').textContent='—'
  $('results').textContent='Checking the two builds…'
  try{
    const {builds,inputs}=await (await fetch('run.json')).json()
    if(inputs.length!==8||builds.length!==2)throw Error()
    const expected=inputs.map(([q,u,d])=>Math.max(0,q*u-d))
    const [before,after]=await Promise.all(builds.map((b,i)=>compute(b,i,inputs)))
    const count=arr=>arr.filter((n,i)=>n===expected[i]).length
    const table=document.querySelector('tbody')
    table.replaceChildren()
    expected.forEach((value,i)=>{
      const row=table.insertRow()
      for(const v of [i+1,money(before[i]),money(after[i]),money(value)])row.insertCell().textContent=v
    })
    $('old').textContent=money(before[0])
    $('fixed').textContent=money(after[0])
    $('results').textContent=count(before)+'/8 → '+count(after)+'/8 passed · Both builds match the run.'
    $('orders').hidden=false
    $('run').textContent='Run again'
  }catch{
    $('results').textContent='Could not verify the builds. Check your connection and browser support for WebAssembly.'
  }finally{$('run').disabled=false}
}
