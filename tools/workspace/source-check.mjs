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
import {locate,normalizeProposal,sourceEdit,promptFor,generateRepair} from './source.mjs'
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
const generated={target:'total',expression:'Math.max(0, n - x)',diagnosis:fix.diagnosis}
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
   if(count===1)return {...generated,expression:'n - x'}
   assert.match(input,/independent tests/)
   return generated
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
 await assert.rejects(attempt(model(()=>{ctrl.abort();return generated}),ctrl.signal),/abort/i)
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
    engine:model(()=>{inference++;return generated})})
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

test('whitespace-only edits trigger specific feedback before another model attempt',async()=>{
 const engine=model(input=>{
   if(!input.includes('rejected'))return {...generated,expression:'n+x'}
   assert.match(input,/identical code/)
   return generated
 })
 const result=await generateRepair(engine,arithmetic,arithmetic.files,[11,11],new AbortController().signal,oracle)
 assert.match(result.rejected[0],/identical code/)
})

test('resolve another file or a return by name while refusing missing and ambiguous targets',()=>{
 const modules={'unit.ts':'export function cost(x:number){\n return x + 2\n}'}
 const answer={target:'cost',expression:'x * 3',diagnosis:'Incorrect unit conversion.'}
 const {edit}=locate(modules,answer)
 assert.equal(edit.after,' return x * 3')
 assert.throws(()=>locate(modules,{...answer,target:'other'}))
 assert.throws(()=>locate({...modules,'other.ts':modules['unit.ts']},answer))
 assert.throws(()=>locate(modules,{...answer,expression:'x; throw 1'}))
})

test('a single explicit model substitution must match one complete expression and still pass syntax checks',()=>{
 const raw={target:'total',expression:'return n + x;',diagnosis:'Use `n - x` instead of `n + x`.'}
 const change=diagnosis=>normalizeProposal(arithmetic.files,{...raw,diagnosis})
 assert.equal(change(raw.diagnosis).expression,'n - x')
 assert.equal(change(raw.diagnosis+raw.diagnosis).expression,'n + x')
 assert.equal(change('Use `9` instead of `unknown`.').expression,'n + x')
 assert.throws(()=>locate(arithmetic.files,change('Use `other()` instead of `x`.')))
 assert.throws(()=>locate(arithmetic.files,change('Use `123; const x=0` instead of `x`.')))
})

test('the two-PC receipt replays and the shipped poster uses the verified expression',async()=>{
 const {replay}=await import('./replay-source.mjs')
 const output=join(dir,'verified')
 assert.deepEqual(await replay(dir,output),{before:7,after:16,tests:16,independent:8})
 const receipt=JSON.parse(await readFile(join(output,'receipt.json'),'utf8'))
 const art=await readFile(new URL('../../docs/poster-studio/art.js',import.meta.url),'utf8')
 assert.ok(art.includes('const tw = '+receipt.proposal.expression+'\n')||art.includes('const tw = '+receipt.proposal.expression+'\r\n'))
})

test('FrameMint uses the original modules and a direct model expression with no specified line',async()=>{
 const {replay}=await import('./replay-source.mjs')
 const path=join(dir,'../framemint/source')
 const spec=await loadProject(path)
 for(const [name,source] of Object.entries(spec.files))
   assert.equal(source,(await readFile(join(path,'..',name),'utf8')).replace(/\r\n/g,'\n'))
 const receipt=JSON.parse(await readFile(join(path,'verified','receipt.json'),'utf8'))
 assert.deepEqual(receipt.proposal,receipt.raw)
 assert.deepEqual(await replay(path,join(path,'verified')),{before:3,after:16,tests:16,independent:4})
})
