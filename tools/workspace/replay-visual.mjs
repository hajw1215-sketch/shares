import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {loadProject} from './project.mjs'
import {oracle} from './host.mjs'
import {applySet,accepts} from './visual.mjs'
import {analyze} from './screen.mjs'
import {locate} from './source.mjs'
import {unifiedDiff} from './trial.mjs'

export async function replayVisual(dir,output){
 const read=async name=>(await readFile(join(output,name),'utf8')).replace(/\r\n/g,'\n')
 const j=await loadProject(dir)
 const r=JSON.parse(await read('receipt.json'))
 assert.equal(j.repair.mode,'visual')
 assert.equal(r.mode,'visual')
 assert.equal(r.name,j.name)
 assert.equal(r.stage,'verified')
 assert.equal(r.attempts.length,2)
 assert.equal(r.rev,1)
 assert.equal(r.total,j.expected.filter(n=>n!==null).length)
 const edits=r.batch.decisions.map(({target,proposal})=>locate(j.files,{target,
   expression:proposal.expression.trim().replace(/^return\s+/,'').replace(/;$/,''),
   diagnosis:'Visual repair'}).edit)
 assert.deepEqual(edits,r.batch.edits)
 assert.equal(await read('repair.diff'),edits.map(unifiedDiff).join(''))
 const fixed=applySet(j.files,edits)
 for(const name of Object.keys(fixed))assert.equal(await read(name),fixed[name])
 const counts=[]
 for(const [index,files] of [j.files,fixed].entries()){
   const actual=await oracle({files,cases:j.cases,entry:j.entry})
   const failures=actual.values.flatMap((v,i)=>accepts(v,j.expected[i])?[]:[{input:j.cases[i],expected:j.expected[i],actual:v}])
   const attempt=r.attempts[index]
   assert.equal(attempt.source,actual.source)
   assert.equal(attempt.digest,actual.digest)
   assert.deepEqual(attempt.failures,failures)
   assert.equal(attempt.passed,r.total-failures.length)
   const image=await readFile(join(output,'screen-'+index+'.webp'))
   const screen=await analyze('data:image/webp;base64,'+image.toString('base64'),j.repair.regions)
   assert.deepEqual(attempt.screen,screen)
   assert.equal(!failures.length&&screen.passed,index===1)
   counts.push({passed:attempt.passed,pixels:screen.observations.map(o=>o.count)})
 }
 assert.equal(r.initial,r.attempts[0].source)
 assert.equal(r.batch.source,r.attempts[1].source)
 assert.notEqual(r.initial,r.batch.source)
 const extra=j.repair.holdout??[]
 const cases=[...j.cases,...extra.map(row=>row.args)]
 assert.equal(r.total+extra.length,r.batch.checks)
 const answers=[...j.expected,...extra.map(row=>row.expected)]
 assert.ok((await oracle({files:fixed,entry:j.entry,cases})).values.every((v,i)=>accepts(v,answers[i])))
 return {changes:edits.length,files:new Set(edits.map(e=>e.file)).size,checks:r.batch.checks,counts}
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 if(process.argv.length!==4)throw Error('Expected project and result directories')
 console.log(JSON.stringify(await replayVisual(...process.argv.slice(2))))
}
