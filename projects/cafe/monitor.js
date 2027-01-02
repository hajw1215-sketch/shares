'use strict'
// Local test page only. Session belongs to a disposable loopback test directory.
async function monitor(credential){
 const $=id=>document.getElementById(id)
 let ticket=credential,stage='',changed=-1
 async function api(action,args){
  const response=await fetch('/join',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+ticket},
   body:JSON.stringify({action,...args}),redirect:'error'})
  if(!response.ok)throw Error('Request rejected')
  const row=await response.json()
  if(row.cafe)display(row.cafe)
  return row
 }
 function display({job:j}){
  if(!j||j.changed<changed)return
  stage=j.stage;changed=j.changed
  const [a,b]=j.results
  const show=(r,id,note)=>{
   if(!r?.screens.length)return
   const value=r.screens[0].total
   $(id).textContent='₩'+value.toLocaleString('en-US')+'  ·  '+(value===11000?'PASS':'FAIL')
   const count=r.screens.reduce((n,s)=>n+12-s.failed.length,0)
   $(note).textContent=count+' / 36 checks passed'
  }
  show(a,'before','fail');show(b,'after','pass')
  $('summary').textContent=({repairing:'Repairing two failures…',rebuild:'Deploying the new build…',verified:'Verified',failed:'Stopped'})[stage]||'Building the kiosk…'
  if(a?.screens.length){
   const s=a.screens[0]
   $('detail').textContent='Basket ₩'+s.total.toLocaleString('en-US')+'   /   expected ₩11,000\n'+s.content+' px content   /   '+s.width+' px viewport'
   $('detail').style.whiteSpace='pre-wrap'
  }
  $('status').textContent=stage==='repairing'?'Checking host patch…':j.method==='local-source'?'Local AI · TypeScript edit':j.method||''
  document.body.dataset.stage=stage
 }
 ticket=(await api('resume',{automatic:true})).ticket
 const panel=cafePanel({$,api,t:s=>s,show:(id,on)=>$(id).hidden=!on})
 async function poll(){
  const row=await api('status',{cafeFrames:panel.frameVersion})
  if(row.cafe?.job&&row.cafe.job.changed>=changed)panel.update(row.cafe)
  if(!['failed','verified','unexpected-result','api-mismatch','cancelled','expired'].includes(stage))setTimeout(poll,220)
 }
 await poll()
}
