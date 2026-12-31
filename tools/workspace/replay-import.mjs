import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {importProject,sample} from './importer.mjs'
import {checkPlan} from './lab-model.mjs'
import {oracle} from './host.mjs'
import {failure,replace} from './lab-repair.mjs'
import {hash} from './core.mjs'

export async function replay(project,dir){
 const read=(file,encoding='utf8')=>readFile(join(dir,file),encoding)
 const {plan,planHash,entry,rounds}=JSON.parse(await read('receipt.json'))
 const input=await importProject(project,entry)
 assert.deepEqual(plan,JSON.parse(await read('plan.json')))
 assert.equal(await hash(plan),planHash)
 assert.ok(rounds.length>=3&&rounds.length<=7)
 checkPlan(plan,rounds[0].interaction.states[0].labels)
 let files=input.files
 for(const [index,row] of rounds.entries()){
  const built=await oracle(sample(entry,files,index?plan.map(x=>x.button):[]))
  assert.equal(row.source,built.source)
  assert.equal(row.digest,built.digest)
  assert.deepEqual(row.interaction.states,built.states)
  const frame=await read('frame-'+index+'.webp',null)
  assert.equal(createHash('sha256').update(frame).digest('hex'),row.canvas)
  if(!index)continue
  const bad=failure(built.states,plan)>=0||row.interaction.overflow.length>0
  assert.equal(bad,index<rounds.length-2)
  if(bad){
   assert.ok(row.edits.length)
   assert.deepEqual(row.edits,JSON.parse(await read('patch-'+(index-1)+'.json')))
   files=row.edits.reduce(replace,files)
  }else assert.equal(row.edits,undefined)
 }
 for(const [file,source] of Object.entries(files))assert.equal(await read(join('fixed',file)),source)
 assert.deepEqual(rounds.at(-1).interaction,rounds.at(-2).interaction)
 return rounds.length
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 const project=process.argv[2]??fileURLToPath(new URL('../../projects/rally/',import.meta.url))
 const dir=process.argv[3]??join(project,'verified')
 console.log('Replayed',await replay(project,dir),'builds. Source, VM interactions and saved frame hashes match.')
}
