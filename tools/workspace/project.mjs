import {readFile,lstat} from 'node:fs/promises'
import {join} from 'node:path'
import {checkVisual,bindings} from './visual.mjs'
import {patch,validate} from './core.mjs'
const check=x=>{if(!x)throw Error('Invalid workspace manifest or source')}
export async function loadProject(dir){
 async function read(name,max){
  const path=join(dir,name),st=await lstat(path)
  check(st.isFile()&&st.size<=max)
  return (await readFile(path,'utf8')).replace(/\r\n/g,'\n')
 }
 const m=JSON.parse(await read('workspace.json',32768))
 check(Array.isArray(m.files)&&m.files.length<=12&&new Set(m.files).size===m.files.length)
 const files={}
 for(const name of m.files){
   check(typeof name==='string'&&/^[a-z][a-z0-9_-]{0,39}\.ts$/.test(name))
   files[name]=await read(name,8192)
 }
 const cases=m.tests.map(t=>t.args),expected=m.tests.map(t=>t.expected)
 const job={name:m.name,entry:m.entry,files,cases,expected,change:m.change??null,repair:m.repair}
 checkProject(job)
 return job
}
export function checkProject(j){
 validate(j)
 check(typeof j.name==='string'&&/^[a-zA-Z][a-zA-Z0-9 _-]{0,44}$/.test(j.name))
 check(Array.isArray(j.expected)&&j.expected.length===j.cases.length&&j.expected.every(v=>Number.isSafeInteger(v)||(v===null&&['visual','vision','react'].includes(j.repair?.mode))))
 const files=patch(j.files,j.change)
 validate({...j,files})
 if(j.repair?.mode==='react'){
   const {app,button}=j.repair
   check(j.change===null&&app==='orbit'&&Object.keys(j.repair).every(k=>['mode','app','button'].includes(k)))
   check(button===undefined||['Solo','Duo','Crew','Back','Confirm','Restart'].includes(button))
   check(JSON.stringify(j.cases)===JSON.stringify([[12,1],[12,2],[12,4],[0,0]])&&
     JSON.stringify(j.expected)==='[null,null,null,0]')
   return
 }
 if(j.repair?.mode==='vision'){
   const {layers}=j.repair
   check(j.change===null&&Object.keys(j.repair).sort().join()==='layers,mode')
   const used=bindings(layers,j.cases.length)
   check(j.expected.every((n,i)=>n!==null||used.has(i)))
   return
 }
 if(j.repair?.mode==='visual')return checkVisual(j)
 if(j.repair?.mode==='source'){
   const {task,holdout=[]}=j.repair
   check(!j.change&&Object.keys(j.repair).every(k=>['mode','task','holdout'].includes(k)))
   check(typeof task==='string'&&task.trim()&&task.length<=400&&JSON.stringify(files).length<=2000)
   check(Array.isArray(holdout)&&holdout.every(t=>Number.isSafeInteger(t.expected)))
   validate({...j,cases:[...j.cases,...holdout.map(t=>t.args)]})
   return
 }
 const {file,line,contract}=j.repair
 check(Object.hasOwn(files,file)&&Number.isInteger(line)&&typeof contract==='string'&&contract.length>0&&contract.length<=500)
 check(/^\s*return\s+[^;\r\n]+;?\s*$/.test(files[file].split('\n')[line-1]||''))
}
export async function propose(engine,j,files,values,signal){
 const {file,line,contract}=j.repair
 const before=files[file].split('\n')[line-1]
 const failed=values.flatMap((actual,i)=>actual===j.expected[i]?[]:[{input:j.cases[i],actual,expected:j.expected[i]}])
 const provider=engine?.list?.find(p=>['llama','ollama'].includes(p.id)&&!p.image&&!p.cloud)
 if(!provider||!failed.length)throw Error('No local repair available')
 const input='Repair TypeScript. '+contract+'\nFile '+file+'\n'+files[file].slice(0,1600)+
   '\nFailed project-level tests: '+JSON.stringify(failed.slice(0,4))+
   '\nReplace only the expression after return on line '+line+'. Reply with JSON {"expression":"..."} using the function parameters.'
 const {text}=await engine.prepare({provider:provider.id,mode:'chat',lang:'en',input},false)(AbortSignal.any([signal,AbortSignal.timeout(60000)]))
 const expr=JSON.parse(text).expression
 check(typeof expr==='string'&&/^[A-Za-z0-9_ .,+*/%?:<>=!&|()-]{1,220}$/.test(expr)&&!expr.includes('//')&&!expr.includes('/*'))
 const edit={file,line,before,after:before.match(/^\s*/)[0]+'return '+expr.trim()}
 patch(files,edit)
 return edit
}
