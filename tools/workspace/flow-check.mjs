import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {oracle} from './host.mjs'
import {pack,flowSpec} from './flow-build.mjs'
import {importProject,sample} from './importer.mjs'
import {hash} from './core.mjs'
import {validateLab} from './lab-core.mjs'
import {assess,planFor} from './flow.mjs'
import {replace} from './lab-repair.mjs'
const root='projects/zest/'
const read=async p=>JSON.parse(await readFile(root+p,'utf8'))

test('form steps accept only bounded numeric values in the registered sample',async()=>{
 const input=await importProject(root,undefined,true)
 const spec=flowSpec(input.entry,input.files,[{field:'Quantity',value:'3'}])
 const {states}=await oracle(spec)
 assert.equal(states[1].fields[0].value,'3')
 for(const step of [{field:'Quantity',value:'-1'},{field:'#password',value:'1'},
  {field:'Quantity',value:'123'},{field:'Quantity',value:'5',extra:true}]){
  assert.throws(()=>flowSpec(input.entry,input.files,[step]))
 }
 assert.throws(()=>validateLab({...spec,repair:{...spec.repair,flow:false}}))
 await assert.rejects(oracle(flowSpec(input.entry,input.files,[{field:'Unknown',value:'3'}])))
})

test('only static local modules and React enter the in-memory build',async()=>{
 for(const code of ['export default import("./test")','export default import.meta.env','export default require("fs")',
  'export default new Worker("other")','export default process.env']){
  await assert.rejects(pack(sample('App.tsx',{'App.tsx':code}),[]))
 }
})

test('replay the local Chromium experiment, including the rejected layout and restoration',async()=>{
 const {pick,plan,planHash}=await read('local/plan.json')
 const c=await read('flow.json')
 assert.deepEqual(planFor(c,pick),plan)
 assert.equal(await hash(plan),planHash)
 const {rounds,outcome,buttons}=await read('local/receipt.json')
 assert.equal(buttons,false)
 assert.equal(outcome,'verified')
 assert.deepEqual(rounds.map(r=>r.stage),['inspect','baseline','layout-drill','rollback','candidate','redeploy','redeploy','verify'])
 const good=await importProject(root,undefined,true)
 let candidate=await importProject(root+'broken',undefined,true)
 for(const [index,r] of rounds.entries()){
  let input=index<4?good:candidate
  if(index===2)input=sample(good.entry,{...good.files,'src/shop.css':good.files['src/shop.css']+'\nbutton { width: 620px; }\n'})
  const built=await pack(input,index?plan.map(p=>p.action):[])
  const local=await oracle(built.spec)
  assert.equal(r.original,built.original)
  assert.equal(r.artifact,built.artifact)
  assert.equal(r.digest,local.digest)
  assert.deepEqual(r.interaction.states,local.states)
  const bytes=await readFile(root+'local/frame-'+index+'.webp')
  assert.equal(r.canvas,createHash('sha256').update(bytes).digest('hex'))
  if(index)assert.equal(assess(plan,r.interaction),r.result)
  if(r.edit)candidate=sample(candidate.entry,replace(candidate.files,r.edit))
 }
 assert.deepEqual(rounds.map(r=>r.result),['discovery','pass','overflow','pass','amount','amount','pass','pass'])
 assert.equal(rounds[1].artifact,rounds[3].artifact)
 assert.deepEqual(rounds[1].interaction,rounds[3].interaction)
 assert.deepEqual(rounds.at(-1).interaction,rounds.at(-2).interaction)
 for(const [path,text] of Object.entries(candidate.files))assert.equal(await readFile(root+'local/fixed/'+path,'utf8'),text)
})
