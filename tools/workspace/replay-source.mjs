import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {loadProject} from './project.mjs'
import {oracle} from './host.mjs'
import {patch} from './core.mjs'
import {locate,normalizeProposal} from './source.mjs'
import {unifiedDiff} from './trial.mjs'

// Reproduce the two builds without connecting to a browser or loading a model.
// This checks the published measurements, not the identity of a remote machine.
export async function replay(projectPath,output){
 const read=async name=>(await readFile(join(output,name),'utf8')).replace(/\r\n/g,'\n')
 const j=await loadProject(projectPath)
 const r=JSON.parse(await read('receipt.json'))
 assert.equal(j.repair.mode,'source')
 assert.equal(r.mode,'source')
 assert.equal(r.stage,'verified')
 assert.equal(r.name,j.name)
 assert.equal(r.attempts.length,2)
 assert.equal(r.total,j.cases.length)
 assert.deepEqual(normalizeProposal(j.files,r.raw),r.proposal)
 const {edit,diagnosis}=locate(j.files,r.proposal)
 assert.equal(diagnosis,r.diagnosis)
 assert.deepEqual(edit,r.fix)
 assert.equal(await read('repair.diff'),unifiedDiff(edit))
 const fixed=patch(j.files,edit)
 for(const file of Object.keys(fixed))assert.equal(await read(file),fixed[file])
 for(const [index,files] of [j.files,fixed].entries()){
   const actual=await oracle({files,cases:j.cases,entry:j.entry})
   const errors=actual.values.flatMap((v,i)=>v===j.expected[i]?[]:
     [{input:j.cases[i],expected:j.expected[i],actual:v}])
   const attempt=r.attempts[index]
   assert.equal(attempt.source,actual.source)
   assert.equal(attempt.digest,actual.digest)
   assert.deepEqual(attempt.failures,errors)
   assert.equal(attempt.passed,j.cases.length-errors.length)
   assert.equal(errors.length===0,index===1)
 }
 assert.equal(r.initial,r.attempts[0].source)
 const other=j.repair.holdout??[]
 const cases=[...j.cases,...other.map(t=>t.args)]
 const check=await oracle({files:fixed,cases,entry:j.entry})
 assert.deepEqual(check.values,[...j.expected,...other.map(t=>t.expected)])
 assert.equal(cases.length,r.checks)
 return {before:r.attempts[0].passed,after:r.attempts[1].passed,tests:j.cases.length,independent:other.length}
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 if(process.argv.length!==4)throw Error('Usage: node tools/workspace/replay-source.mjs PROJECT OUTPUT')
 console.log(await replay(...process.argv.slice(2)))
}
