const steps=[
  ['Choose the two-person pass','The model received this image and the goal of booking for two. It read the label “Duo” and selected that button.'],
  ['Stop at $14','The model read $14 from the screen. The host stopped before confirmation, checked the calculation and asked for a new expression.'],
  ['Deploy the fix','The new calculation multiplies ticketPrice by guests. It passed 11 checks. The laptop rebuilt it and the model selected Duo again.'],
  ['Verify the new total','The screen now says $24. The model reading, app state and independent price check agree. The host allows the Confirm click.'],
  ['Read the pass','The model read “Booked” and $24 on the final screen. No real tickets were issued.']
]
const el=id=>document.getElementById(id)
let index=0
function select(i){
 index=i
 const [title,text]=steps[i]
 el('title').textContent=title
 el('text').textContent=text
 el('frame').src='frame-'+i+'.webp'
 el('frame').alt=title
 el('prev').disabled=i===0
 el('next').textContent=i===4?'Replay ↺':'Next step →'
 document.querySelectorAll('.timeline button').forEach((b,n)=>b.setAttribute('aria-current',n===i?'step':'false'))
}
steps.forEach(([title],i)=>{
 const b=document.createElement('button')
 b.textContent='0'+(i+1)
 b.setAttribute('aria-label','Step '+(i+1)+' — '+title)
 b.onclick=()=>select(i)
 document.querySelector('.timeline').append(b)
})
el('prev').onclick=()=>select(Math.max(0,index-1))
el('next').onclick=()=>select((index+1)%steps.length)
function mode(live){
 el('try').setAttribute('aria-pressed',String(live))
 el('replay').setAttribute('aria-pressed',String(!live))
 el('guide').hidden=el('demo').hidden=!live
 el('record').hidden=el('frame').hidden=live
 el('source').textContent=live?'INTERACTIVE SAMPLE':'LAPTOP RENDER'
}
el('replay').onclick=()=>mode(false)
el('try').onclick=()=>mode(true)
select(0)
