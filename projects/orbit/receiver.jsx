import React from 'react'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {Orbit} from './App.jsx'

// Only the trusted sample component mounts here. Project TypeScript runs in
// the workspace VM. A click can name an existing button, never a selector.
let active
const requireState=ok=>{if(!ok)throw Error('Unexpected Orbit state')}
export function reset(){
 active?.root.unmount()
 if(active)active.el.hidden=true
 active=null
}
function inspect(el){
 const view=el.querySelector('.orbit')
 const {page,seats,total}=view.dataset
 const buttons=Array.from(view.querySelectorAll('button'),b=>b.getAttribute('aria-label'))
 return {page,seats:Number(seats),total:Number(total),buttons}
}

// The sample draws all its content as full-width SVG strips, including
// the children of HTML buttons. Composite only these rendered app layers.
async function raster(el){
 const view=el.querySelector('.orbit')
 const bounds=view.getBoundingClientRect()
 requireState(bounds.width>0&&Math.abs(bounds.height*416/bounds.width-520)<3)
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('width','416')
 svg.setAttribute('height','520')
 for(const layer of view.querySelectorAll('svg')){
   const r=layer.getBoundingClientRect()
   requireState(Math.abs(r.width-bounds.width)<1&&r.height>0)
   const copy=layer.cloneNode(true)
   copy.setAttribute('y',String(Math.round((r.top-bounds.top)*416/bounds.width)))
   svg.append(copy)
 }
 requireState(!svg.querySelector('image,script,foreignObject,use,style,a'))
 const data=new XMLSerializer().serializeToString(svg)
 const url=URL.createObjectURL(new Blob([data],{type:'image/svg+xml'}))
 try{
   const picture=new Image()
   picture.src=url
   await picture.decode()
   const canvas=document.createElement('canvas')
   canvas.width=416;canvas.height=520
   canvas.getContext('2d').drawImage(picture,0,0)
   return canvas
 }finally{URL.revokeObjectURL(url)}
}
export async function perform(el,{id,parent,button,source,price,valid}){
 valid()
 if(!button){
   reset()
   el.hidden=false
   const obj=active={root:createRoot(el),el,source,price}
   flushSync(()=>obj.root.render(<Orbit price={(...args)=>obj.price(...args)} report={r=>obj.resolve?.(r)}/>))
 }else{
   const obj=active
   requireState(obj&&obj.el===el&&obj.source===source&&obj.last===parent&&
     JSON.stringify(obj.state)===JSON.stringify(inspect(el)))
   const choices=[...el.querySelectorAll('.orbit button')].filter(b=>b.getAttribute('aria-label')===button)
   requireState(choices.length===1&&choices[0].getBoundingClientRect().width>0&&!choices[0].disabled)
   obj.price=price
   const event=await new Promise((ok,fail)=>{
     const timer=setTimeout(()=>fail(Error('React transition timed out')),12000)
     obj.resolve=r=>{clearTimeout(timer);ok(r)}
     valid()
     choices[0].click()
   })
   obj.resolve=null
   requireState(event?.button===button)
   for(let i=0;i<100&&inspect(el).page!==event.page;i++)await new Promise(r=>setTimeout(r,25))
   valid()
   const next=inspect(el)
   requireState(next.page===event.page&&next.total===event.total&&next.seats===event.seats)
 }
 const state=inspect(el)
 const canvas=await raster(el)
 valid()
 requireState(JSON.stringify(state)===JSON.stringify(inspect(el)))
 active.last=id
 active.state=state
 // A human click outside a trial must never reuse a terminated worker.
 active.price=()=>{throw Error('Inactive trial')}
 return {canvas,interaction:{...state,button:button??null}}
}
