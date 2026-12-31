// Runs inside QuickJS only.
import React from 'react'
import {create} from 'react-test-renderer'
export {React}
export function mount(App){
 const root=create(null)
 root.unstable_flushSync(()=>root.update(React.createElement(App)))
 return index=>{
  if(index>=0)root.unstable_flushSync(()=>root.root.findAllByType('button')[index].props.onClick())
  function clean(node){
   if(typeof node==='string')return node
   return [node.type,node.props.className||'',(node.children||[]).map(clean)]
  }
  return JSON.stringify(clean(root.toJSON()))
 }
}
