import variant from '@jitl/quickjs-singlefile-mjs-release-sync'
import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core'
import {hash} from './core.mjs'

export function ensure(ok,msg='Invalid React project'){if(!ok)throw Error(msg)}
export const pathOK=s=>typeof s==='string'&&/^(?:[a-zA-Z][\w-]*\/){0,7}[a-zA-Z][\w-]*\.(?:jsx?|tsx?|css)$/.test(s)&&s.length<=128
export const quantity=x=>typeof x==='string'&&/^\d{1,2}$/.test(x)
export const inputStep=s=>s&&typeof s==='object'&&Object.keys(s).length===2&&typeof s.field==='string'&&
 /^[a-zA-Z][a-zA-Z0-9 _-]{0,31}$/.test(s.field)&&quantity(s.value)
export function validateLab({files,entry,repair,expected,change,cases,name}){
 ensure(name==='React Lab'&&expected?.length===0&&cases?.length===0&&change===null&&repair.mode==='lab')
 ensure(Array.isArray(repair.steps)&&repair.steps.length<=8&&repair.steps.every(s=>repair.flow===true&&inputStep(s)||typeof s==='string'&&s.length<=48&&s.trim()))
 ensure(Object.hasOwn(files,entry)&&Object.keys(files).length<=24&&JSON.stringify(files).length<=32768)
 for(const [file,body] of Object.entries(files))ensure(pathOK(file)&&typeof body==='string'&&body.length<=16384)
}
export function candidates(file,id){
 ensure(/^\.{1,2}\/[\w./-]+$/.test(id),'Only relative imports and React are supported')
 const parts=file.split('/').slice(0,-1)
 for(const segment of id.split('/')){
  if(segment==='..')ensure(parts.pop())
  else if(segment!=='.')parts.push(segment)
 }
 return ['','.tsx','.jsx','.ts','.js','.css','/index.tsx','/index.jsx','/index.ts','/index.js'].map(x=>parts.join('/')+x).filter(pathOK)
}
export function styles(body){
 const rules=[]
 const rest=body.replace(/\/\*[\s\S]*?\*\//g,'').replace(/([^{]+)\{([^{}]*)\}/g,(_,selector,declarations)=>{
  const props=[]
  for(const declaration of declarations.split(';').map(x=>x.trim()).filter(Boolean)){
   const [key,value,...more]=declaration.split(':').map(x=>x.trim())
   ensure(!more.length&&/^(?:width|height|max-width|min-height|padding|margin(?:-top|-bottom)?|background(?:-color)?|color|border-radius|font-size|font-weight|line-height|letter-spacing|text-align|display|gap|align-items|justify-content|flex-direction)$/.test(key),'CSS property '+key)
   ensure(value&&/^(?:#[0-9a-fA-F]{3,8}|[a-z-]{1,24}|\d{1,3}(?:\.\d{1,3})?(?:px|%|rem)?(?: +\d{1,3}(?:px|%|rem)?){0,3})$/.test(value),'CSS value')
   props.push([key,value])
  }
  for(const sel of selector.split(',').map(x=>x.trim())){
   ensure(/^\.?[a-zA-Z][\w-]*$/.test(sel),'Use tag or class selectors')
   rules.push([sel,props])
  }
  return ''
 })
 ensure(!rest.trim()&&rules.length<=120,'Invalid CSS')
 return rules
}
export async function compileLab(ts,{files,entry},runtime){
 const modules=[],rules=[]
 for(const [file,body] of Object.entries(files)){
  let code=''
  if(file.endsWith('.css'))rules.push(...styles(body))
  else{
   const result=ts.transpileModule(body,{fileName:file,compilerOptions:{
    target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,
    newLine:ts.NewLineKind.LineFeed,removeComments:true
   },reportDiagnostics:true})
   ensure(!result.diagnostics.length,'Syntax error in '+file)
   code=result.outputText.replace(/\brequire\(("[^"]*")\)/g,(_,quoted)=>{
    const id=JSON.parse(quoted)
    const resolved=id==='react'?id:candidates(file,id).find(key=>Object.hasOwn(files,key))
    ensure(resolved,'Missing import '+id)
    return 'require('+JSON.stringify(resolved)+')'
   })
  }
  modules.push(JSON.stringify(file)+':function(exports,require){\n'+code+'\n}')
 }
 const code='var global=globalThis,console={error(){},log(){},warn(){}},setTimeout=()=>0,clearTimeout=()=>{};\n'+runtime+
  '\nvar React=Lab.React, step=(()=>{const mods={'+modules.join(',')+'},cache=Object.create(null);'+
  'function load(id){if(id==="react")return React;if(!Object.hasOwn(mods,id))throw Error();'+
  'if(!cache[id])mods[id](cache[id]={},load);return cache[id]}return Lab.mount(load('+JSON.stringify(entry)+').default)})()'
 return {source:await hash(files),digest:await hash([code,rules]),code,rules}
}
export async function describe(tree,flow=false){
 let count=0
 const labels=[],outputs=[],fields=[],pages=[]
 function walk(node){
  ensure(++count<128)
  if(typeof node==='string'){ensure(node.length<=256);return node}
  ensure(Array.isArray(node)&&(node.length===3||flow&&node.length===5&&node[0]==='input'))
  const [tag,cls,children]=node
  if(flow&&tag==='input'){
   const [,,,field,value]=node
   ensure(inputStep({field,value})&&typeof cls==='string'&&/^[\w -]{0,96}$/.test(cls)&&Array.isArray(children)&&!children.length)
   ensure(fields.length<3&&!fields.some(f=>f.field===field))
   fields.push({field,value})
   return ''
  }
  ensure(typeof tag==='string'&&/^(?:main|header|footer|section|article|div|p|span|strong|small|h[1-4]|button|output|ul|ol|li)$/.test(tag))
  ensure(typeof cls==='string'&&/^[\w -]{0,96}$/.test(cls)&&Array.isArray(children))
  const text=children.map(walk).join('').trim()
  if(tag==='button'){ensure(text&&text.length<=48&&!labels.includes(text));labels.push(text)}
  if(flow&&tag==='h1')pages.push(text)
  if(tag==='output')outputs.push(text)
  return text
 }
 walk(tree)
 ensure(outputs.length===1&&outputs[0].length<=64&&labels.length>0&&labels.length<=16,'Expected one output and uniquely labeled buttons')
 if(flow)ensure(pages.length===1&&pages[0]&&pages[0].length<=60,'Expected a single page heading')
 return {tree:await hash(tree),labels,output:outputs[0],...flow?{fields,page:pages[0]}:{}}
}
export async function openLab({code},flow=false){
 const mod=await newQuickJSWASMModuleFromVariant(variant)
 const vm=mod.newContext()
 vm.runtime.setMemoryLimit(32*1024*1024)
 vm.runtime.setMaxStackSize(768*1024)
 function evaluate(script,read){
  const end=performance.now()+1800
  vm.runtime.setInterruptHandler(()=>performance.now()>end)
  const value=vm.evalCode(script)
  if(value.error){value.error.dispose();throw Error('React VM failed')}
  try{
   if(!read)return
   ensure(vm.typeof(value.value)==='string')
   const text=vm.getString(value.value)
   ensure(text.length<=12000)
   return JSON.parse(text)
  }finally{value.value.dispose()}
 }
 try{evaluate(code)}catch(e){vm.dispose();throw e}
 let last
 return {close:()=>vm.dispose(),async step(label){
  const typing=flow&&inputStep(label)
  const index=!last?-1:typing?last.fields.findIndex(x=>x.field===label.field):last.labels.indexOf(label)
  ensure(last?index>=0:label==null,'Button unavailable')
  const tree=evaluate('step('+index+(typing?','+JSON.stringify(label.value):'')+')',true)
  last=await describe(tree,flow)
  return {tree,state:last}
 }}
}
export async function simulate(built,steps,flow=false){
 const app=await openLab(built,flow),states=[]
 try{
  for(const label of [null,...steps])states.push((await app.step(label)).state)
  return states
 }finally{app.close()}
}
