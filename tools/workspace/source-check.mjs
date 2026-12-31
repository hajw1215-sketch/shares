import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {workspace} from './host.mjs'
import {writeMailbox} from '../../developer/report-agent.mjs'
import {sourceEdit,promptFor,generateRepair} from './source.mjs'
import {checkProject,loadProject} from './project.mjs'
import {oracle} from './host.mjs'
import {patch} from './core.mjs'

const dir=fileURLToPath(new URL('../../projects/poster-width/',import.meta.url))
const project=await loadProject(dir)
const arithmetic={files:{
 'bill.ts':"import { net } from './math'\nexport function solve(n:number,x:number){\n return net(n,x)\n}",
 'math.ts':'export function net(n:number,x:number){\n const total = n + x\n return total\n}'},
 name:'Calculation',entry:'bill.ts',change:null,cases:[[8,3],[6,5]],expected:[5,1],
 repair:{mode:'source',task:'Deduct a charge without a negative balance.',holdout:[{args:[2,57],expected:0}]}}
const fix={before:'const total=n+x;',after:'const total = Math.max(0, n - x)',diagnosis:'Adds the charge.'}
const model=callback=>({list:[{id:'llama',model:'stub'}],prepare:({input})=>async()=>({text:JSON.stringify(callback(input))})})

test('the task names no target, nor does the model see private cases',()=>{
 checkProject(arithmetic)
 const prompt=promptFor(arithmetic,arithmetic.files,[11,11])
 assert.match(prompt,/math.ts/)
 assert.match(prompt,/"actual":11/)
 assert.doesNotMatch(prompt,/57|Math.max/)
 for(const extra of [{file:'math.ts'},{line:2},{holdout:[{args:[1],expected:'2'}]}])
   assert.throws(()=>checkProject({...arithmetic,repair:{...arithmetic.repair,...extra}}))
})
test('candidate must preserve the statement and match one location',()=>{
 const {edit}=sourceEdit(arithmetic.files,fix)
 assert.equal(edit.file,'math.ts')
 assert.equal(edit.line,2)
 assert.equal(edit.after,' const total = Math.max(0, n - x)')
 for(const after of ['return 2','const total = process.exit()','const total=x; return 0',
 'const total=()=>1','const total=other','const total=n += x','const total = n + x',
 'const total = new Array(99)','const total= x\nreturn 2','const total=x /* test */'])
   assert.throws(()=>sourceEdit(arithmetic.files,{...fix,after}),after)
 assert.throws(()=>sourceEdit({...arithmetic.files,'copy.ts':arithmetic.files['math.ts']},fix))
 assert.throws(()=>sourceEdit(arithmetic.files,{...fix,before:'const total=n-x'}))
})
test('retry uses failed checks without disclosing their inputs and keeps source intact',async()=>{
 const outputs=await oracle(arithmetic)
 let count=0
 const engine=model(input=>{
   assert.ok(!input.includes('57'))
   count++
   if(count===1)return {...fix,after:'const total = n - x'}
   assert.match(input,/independent tests/)
   return fix
 })
 const result=await generateRepair(engine,arithmetic,arithmetic.files,outputs.values,new AbortController().signal,oracle)
 assert.equal(count,2)
 assert.equal(result.checks,3)
 assert.equal(result.rejected.length,1)
 assert.ok(arithmetic.files['math.ts'].includes('n + x'))
 assert.deepEqual((await oracle({...arithmetic,files:patch(arithmetic.files,result.edit)})).values,arithmetic.expected)
})
test('stop on cancellation, exhausted retries or missing local model, with no repair fallback',async()=>{
 const attempt=(engine,signal=new AbortController().signal)=>generateRepair(engine,arithmetic,arithmetic.files,[11,11],signal,oracle)
 let tries=0
 await assert.rejects(attempt(model(()=>{tries++;return {}})),/No verified/)
 assert.equal(tries,3)
 await assert.rejects(attempt(null),/local model/)
 const ctrl=new AbortController()
 await assert.rejects(attempt(model(()=>{ctrl.abort();return fix}),ctrl.signal),/abort/i)
})
test('reproduce the original poster bug from committed source',async()=>{
 const {values}=await oracle(project)
 assert.deepEqual(values.slice(0,3),[1440,1920,1056])
 assert.deepEqual(project.expected.slice(0,3),[960,960,960])
})

test('only the approved session gets a patch after matching numeric results',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'source-loop-'))
 const r={workspace24:true}
 let inference=0
 const hub=await workspace({dir,device:{label:'test'},eligible:()=>({connected:r}),allowed:()=>true,
    engine:model(()=>{inference++;return fix})})
 t.after(async()=>{hub.close();await delay(100);await rm(dir,{force:true,recursive:true,maxRetries:4})})
 async function waitFor(fn){
  for(let n=0;n<180;n++){
   if(await fn())return
   await delay(100)
  }
  assert.fail('timeout')
 }
 const path=name=>join(dir,'workspace',name+'.json')
 let state
 await waitFor(async()=>{
   try{state=JSON.parse(await readFile(path('state'),'utf8'));return state.allowed}catch{return false}
 })
 const id=randomUUID()
 await writeMailbox(path('submit'),{id,nonce:state.nonce,at:Date.now(),spec:arithmetic},true)
 let files
 for(const rev of [0,1]){
   await waitFor(()=>hub.view(r)?.job?.stage==='offered')
   const post=(op,data={})=>hub.handle(r,{op,rev,id,...data})
   await assert.rejects(hub.handle({...r},{op:'take',id,rev}))
   const m=await post('take')
   if(rev===1){
     assert.equal(m.files,undefined)
     assert.equal(inference,1)
     assert.equal(m.edit.file,'math.ts')
   }
   files=patch(m.files??files,m.edit)
   const {source,digest,values}=await oracle({...arithmetic,files})
   await assert.rejects(post('saved',{source:'stale'}))
   await post('saved',{source})
   await post('built',{source,digest})
   await post('result',{digest,values})
 }
 assert.equal(hub.view(r).job.stage,'verified')
 const job=JSON.parse(await readFile(path(id),'utf8'))
 assert.deepEqual(job.attempts.map(row=>row.passed),[0,2])
 assert.notEqual(job.attempts[0].digest,job.attempts[1].digest)
 assert.equal(job.checks,3)
 assert.equal(job.mode,'source')
})
