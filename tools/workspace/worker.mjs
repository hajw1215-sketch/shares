import {patch,build,run,validate,hash} from './core.mjs'
importScripts('/cafe-typescript.js')
let built,project
self.onmessage=async({data:m})=>{
 try{
  if(m.op==='edit'){
    project={files:patch(m.files,m.edit),entry:m.entry,cases:m.cases}
    validate(project)
    postMessage({files:project.files,source:await hash(project.files)})
  }else if(m.op==='build'){
    if(await hash(m.files)!==await hash(project.files))throw Error()
    built=await build(ts,{...project,files:m.files})
    postMessage({source:built.source,digest:built.digest})
  }else if(m.op==='run'){
    postMessage({values:await run(built.code,project.cases)})
  }else throw Error()
 }catch{postMessage({error:true})}
}
