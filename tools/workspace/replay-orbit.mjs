import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {loadProject} from './project.mjs'
import {folder,testOrbit} from './orbit.mjs'
import {orbit} from './bundle.mjs'
import {unifiedDiff} from './trial.mjs'

// No connection to a laptop or model. Recompute the submitted source,
// compiled outputs, click transitions, canvas hashes and regression checks.
export async function replay(path=join(folder,'verified')){
 const read=name=>readFile(join(path,name))
 const spec=await loadProject(folder)
 const report=JSON.parse(await read('receipt.json'))
 const saved=report.steps
 let i=0,decisions=0,repairs=0,frame
 const capture=async(project,parent)=>{
   assert.equal(parent,i||undefined)
   const row=saved[i]
   assert.equal(row.frame,'frame-'+i+'.webp')
   assert.equal(project.repair.button??null,row.interaction.button)
   assert.deepEqual(JSON.parse(await read(row.frame.replace('webp','json'))),row)
   frame=await read(row.frame)
   i++
   return {row,bytes:frame,parent:i}
 }
 const ask=async request=>{
   if(request.image){
     assert.equal(request.image,frame.toString('base64'))
     return saved[decisions++].response
   }
   return report.fix.rejected[repairs++]?.answer??report.fix.answer
 }
 const {report:replayed,files}=await testOrbit({spec,guests:report.goal.guests,app:(await orbit()).version,capture,ask})
 assert.equal(i,saved.length)
 assert.equal(decisions,i)
 assert.equal(report.status,replayed.status)
 assert.equal(report.contract,replayed.contract)
 assert.deepEqual(report.fix,replayed.fix)
 if(report.fix){
   assert.equal(repairs,report.fix.rejected.length+1)
   assert.equal((await read('repair.diff')).toString().replaceAll('\r\n','\n'),unifiedDiff(report.fix.edit))
 }
 for(const [name,text] of Object.entries(files))assert.equal((await read(name)).toString().replaceAll('\r\n','\n'),text)
 return {status:replayed.status,frames:i,buttons:saved.map(r=>r.interaction.button).filter(Boolean),checks:replayed.fix?.checks}
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename)console.log(await replay(process.argv[2]))
