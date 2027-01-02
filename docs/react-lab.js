'use strict'
// The guest renders a closed projection of a VM-owned sample. Never attach
// untrusted listeners, HTML, stylesheets, resource URLs or selectors.
async function reactLab(host,steps,advance,valid){
 const root=document.createElement('div')
 host.replaceChildren(root)
 host.hidden=false
 host.style.overflow='auto'
 const shadow=root.attachShadow({mode:'closed'})
 const frame=document.createElement('div')
 Object.assign(frame.style,{width:'416px',height:'520px',overflow:'hidden',contain:'strict',font:'16px Arial',textAlign:'left',color:'#142743',backgroundColor:'#ffffff'})
 shadow.append(frame)
 const states=[],overflow=[]
 let buttons=[],pending,fields
 function render({tree,rules,state}){
  valid()
  states.push(state)
  buttons=[];fields=new Map()
  function node(data){
   if(typeof data==='string')return document.createTextNode(data)
   const [tag,cls,children]=data
   const el=document.createElement(tag)
   Object.assign(el.style,{boxSizing:'border-box',margin:'0',padding:'0',border:'none',fontFamily:'Arial'})
   const names=cls.split(' ').map(x=>'.'+x)
   for(const [sel,props] of rules)if(sel===tag||names.includes(sel)){
    for(const [key,value] of props)el.style.setProperty(key,value)
   }
   if(tag==='input'){
    const [,,,field,value]=data
    el.type='number';el.readOnly=true;el.autocomplete='off'
    el.value=value;el.setAttribute('aria-label',field)
    fields.set(field,el)
    el.oninput=e=>{
     if(!e.isTrusted&&pending===el)pending=advance({field,value:el.value})
    }
   }
   if(tag==='button'){
    el.type='button'
    buttons.push(el)
    el.onclick=e=>{
     if(!e.isTrusted&&pending===el)pending=advance(el.textContent.trim())
    }
   }
   el.append(...children.map(node))
   return el
  }
  frame.replaceChildren(node(tree))
  if(buttons.some((b,i)=>b.textContent.trim()!==state.labels[i])||
     frame.querySelector('output')?.textContent.trim()!==state.output)throw Error('render')
  if(state.fields&&(frame.querySelector('h1')?.textContent.trim()!==state.page||
     state.fields.some(f=>fields.get(f.field)?.value!==f.value)))throw Error('form state')
  const box=frame.getBoundingClientRect()
  if(box.width<1)throw Error('hidden')
  for(const el of frame.querySelectorAll('*')){
   const rect=el.getBoundingClientRect()
   if((rect.right>box.right+1||rect.bottom>box.bottom+1)&&overflow.length<8)
    overflow.push({tag:el.localName,width:Math.round(rect.width),available:el.parentElement.clientWidth})
  }
 }
 render(await advance(null))
 for(const label of steps){
  valid()
  if(typeof label==='object'){
   const input=fields.get(label.field)
   if(!input?.getClientRects().length)throw Error('missing field')
   pending=input
   input.value=label.value
   input.dispatchEvent(new Event('input',{bubbles:true}))
   if(!pending?.then)throw Error('no event')
   render(await pending)
   pending=null
   continue
  }
  const button=buttons.find(b=>b.textContent.trim()===label)
  if(!button||!button.getClientRects().length)throw Error('unavailable')
  pending=button
  button.click()
  if(!pending?.then)throw Error('no click')
  render(await pending)
  pending=null
 }
 // Repaint this sample's measured boxes and glyph positions only.
 const canvas=document.createElement('canvas')
 canvas.width=416;canvas.height=520
 const ctx=canvas.getContext('2d'),base=frame.getBoundingClientRect()
 function draw(el){
  const r=el.getBoundingClientRect(),s=getComputedStyle(el)
  if(!r.width||!r.height)return
  ctx.fillStyle=s.backgroundColor
  ctx.beginPath()
  ctx.roundRect(r.x-base.x,r.y-base.y,r.width,r.height,parseFloat(s.borderRadius)||0)
  ctx.fill()
  if(el.localName==='input'){
   ctx.fillStyle=s.color;ctx.font=s.fontWeight+' '+s.fontSize+' Arial';ctx.textBaseline='middle'
   ctx.fillText(el.value,r.x-base.x+parseFloat(s.paddingLeft),r.y-base.y+r.height/2)
  }
  for(const child of el.childNodes){
   if(child.nodeType===1){draw(child);continue}
   const range=document.createRange()
   range.selectNodeContents(child)
   const rect=range.getBoundingClientRect()
   ctx.fillStyle=s.color
   ctx.font=s.fontWeight+' '+s.fontSize+' Arial'
   ctx.letterSpacing=s.letterSpacing==='normal'?'0px':s.letterSpacing
   ctx.textBaseline='middle'
   ctx.fillText(child.data.replace(/\s+/g,' '),rect.left-base.left,rect.top-base.top+rect.height/2)
  }
 }
 draw(frame)
 return {canvas,interaction:{states,overflow}}
}
