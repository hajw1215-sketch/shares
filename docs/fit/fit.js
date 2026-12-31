'use strict'
const $=id=>document.getElementById(id)
const modes=Array.from(document.querySelectorAll('[data-size]'))
let selected=new URLSearchParams(location.search).get('screen')==='mine'?0:1440,fixed=false
function render(){
 const target=selected||boardingWidth()
 const sample=document.createElement('canvas')
 const before=boardingPass(sample,target,'fixed')
 const current=fixed?boardingPass(sample,target,'fit'):before
 const card=$('ticket')
 card.width=target;card.height=sample.height
 card.getContext('2d').drawImage(sample,0,0)
 const ok=current.edge&&target===current.buffer
 const state=ok?'PASS · Gate 08':!current.edge?'FAIL · Clipped edge':'FAIL · Excess width'
 card.setAttribute('aria-label','Night Express, Seoul to Busan. '+state)
 $('result').textContent=state
 $('result').className=ok?'ok':''
 $('size').textContent=current.buffer+' / '+target+' px'
 $('msg').textContent=fixed?'Retested locally. The bitmap now matches the target width.':ok?'The control fits. Try Wide test to reproduce the bug.':!before.edge?'Striped area = missing pixels. The ticket ran out of bitmap.':'The edge is visible but the canvas allocates too much space.'
 $('run').textContent=fixed?'Show original ↺':ok?'Try wide test →':'Run auto-fix →'
 modes.forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.size)===selected))
 $('receipt').textContent=['ShareS / Night Express · '+(selected?selected===1024?'Control':'Wide test':'My screen'),
   'Target '+target+' px · original bitmap 1024 px · edge '+(before.edge?'present':'missing'),
   fixed?'Local repair · '+current.buffer+' px · '+state:'Original · '+state].join('\n')
 $('copied').textContent=''
}
modes.forEach(b=>b.onclick=()=>{fixed=false;selected=Number(b.dataset.size);render()})
$('run').onclick=()=>{
 if(!fixed&&(selected||boardingWidth())===1024)selected=1440
 else fixed=!fixed
 render()
}
$('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText($('receipt').textContent);$('copied').textContent='Copied. Review it before sharing.'}
 catch{$('copied').textContent='Select and copy the three lines above.'}
}
addEventListener('resize',()=>{if(!selected)render()})
render()
fetch('./run.json').then(r=>r.ok?r.json():Promise.reject()).then(run=>{
 const [a,b]=run.results
 if(run.stage!=='verified'||a.target!==b.target||a.passed||!b.passed||!run.control.passed)throw Error()
 $('one').textContent='The 1,024 px control passed. The laptop needed '+a.target.toLocaleString('en-US')+' px. Its original 1,024 px canvas '+(a.edge?'allocated extra space.':'lost the right edge.')
 $('two').textContent=(run.method==='local-model'?'The main PC’s local model chose':'The main PC’s fallback rule selected')+' the fit policy from two options. It sizes the bitmap to the target.'
 $('three').textContent='The same laptop drew the ticket again. The width matched and the edge pixel passed. Total time '+(run.elapsedMs/1000).toFixed(2)+' seconds.'
 const link=document.createElement('a');link.href='run.json';link.textContent='Inspect the recorded measurements ↗'
 $('record').replaceChildren(link)
}).catch(()=>{$('record').textContent='Workflow overview. No verified field record loaded.'})
