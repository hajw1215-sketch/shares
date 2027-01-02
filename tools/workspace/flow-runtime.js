// Isolated VM only. A controlled quantity field accepts synthetic test values.
import React from 'react'
import {create} from 'react-test-renderer'
export {React}
export function mount(App){
 const root=create(null)
 const flush=fn=>root.unstable_flushSync(fn)
 flush(()=>root.update(React.createElement(App)))
 function clean(n){
  if(typeof n==='string')return n
  const {type,props,children}=n
  if(props.hidden||props.disabled||props.style||props.dangerouslySetInnerHTML)throw Error()
  const cls=props.className||''
  if(type==='input'){
   if(props.type!=='number'||typeof props.onChange!=='function')throw Error()
   return [type,cls,[],props['aria-label'],String(props.value)]
  }
  return [type,cls,(children||[]).map(clean)]
 }
 return (index,value)=>{
  if(index>=0)flush(()=>{
   if(value===undefined)root.root.findAllByType('button')[index].props.onClick()
   else{
    const target={value,valueAsNumber:Number(value)}
    root.root.findAllByType('input')[index].props.onChange({target,currentTarget:target})
   }
  })
  return JSON.stringify(clean(root.toJSON()))
 }
}
