import variant from '@jitl/quickjs-singlefile-mjs-release-sync'
import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core'

const check=ok=>{if(!ok)throw Error('Invalid project')}
const name=s=>typeof s==='string'&&/^[a-z][a-z0-9_-]{0,39}\.ts$/.test(s)
const text=s=>typeof s==='string'&&s.length>0&&s.length<=8192&&!s.includes('\0')
export async function hash(x){
 const b=new TextEncoder().encode(JSON.stringify(x))
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('')
}
export function validate({files,entry,cases}){
 check(files&&Object.getPrototypeOf(files)===Object.prototype&&Object.keys(files).length<=12)
 check(name(entry)&&Object.hasOwn(files,entry))
 for(const [key,value] of Object.entries(files))check(name(key)&&text(value))
 check(JSON.stringify(files).length<=32768)
 check(Array.isArray(cases)&&cases.length>0&&cases.length<=128&&cases.every(row=>
   Array.isArray(row)&&row.length<=12&&row.every(Number.isSafeInteger)))
}
export function patch(files,edit){
 if(edit===null)return {...files}
 const {file,line,before,after}=edit
 check(name(file)&&Object.hasOwn(files,file)&&Number.isInteger(line)&&line>=1)
 check([before,after].every(x=>text(x)&&x.length<320&&!/[\r\n]/.test(x))&&before!==after)
 const lines=files[file].split('\n')
 check(lines[line-1]===before)
 lines[line-1]=after
 return {...files,[file]:lines.join('\n')}
}
export async function build(ts,project){
 validate(project)
 const {files,entry}=project
 const modules=[]
 for(const file of Object.keys(files).sort()){
   const r=ts.transpileModule(files[file],{fileName:file,compilerOptions:{
     module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,newLine:ts.NewLineKind.LineFeed,removeComments:true
   },reportDiagnostics:true})
   if(r.diagnostics?.length)throw Error('Compile failed')
   modules.push(JSON.stringify('./'+file.slice(0,-3))+':function(exports,require){\n'+r.outputText+'\n}')
 }
 const code='(function(){const modules={'+modules.join(',')+'},cache=Object.create(null);'+
   'function load(id){if(!Object.hasOwn(modules,id))throw Error("Unknown module");'+
   'if(!cache[id]){cache[id]={};modules[id](cache[id],load)}return cache[id]}'+
   'return load('+JSON.stringify('./'+entry.slice(0,-3))+').solve})()'
 return {source:await hash(files),digest:await hash(code),code}
}
// No host callbacks, package resolution, browser APIs or native I/O in the VM.
let runtime
export async function run(code,cases){
 const mod=await (runtime??=newQuickJSWASMModuleFromVariant(variant))
 const vm=mod.newContext()
 try{
   vm.runtime.setMemoryLimit(12*1024*1024)
   vm.runtime.setMaxStackSize(256*1024)
   const deadline=performance.now()+900
   vm.runtime.setInterruptHandler(()=>performance.now()>deadline)
   const value=vm.evalCode(code)
   if(value.error){value.error.dispose();throw Error('Module failed')}
   const solve=value.value
   try{
     return cases.map(row=>{
       const args=row.map(x=>vm.newNumber(x))
       try{
         const ret=vm.callFunction(solve,vm.undefined,...args)
         if(ret.error){ret.error.dispose();throw Error('Execution failed')}
         try{
           if(vm.typeof(ret.value)!=='number')throw Error('Numeric outputs only')
           const n=vm.getNumber(ret.value)
           check(Number.isSafeInteger(n))
           return n
         }finally{ret.value.dispose()}
       }finally{for(const a of args)a.dispose()}
     })
   }finally{solve.dispose()}
 }finally{vm.dispose()}
}
