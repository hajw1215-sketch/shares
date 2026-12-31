import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {deepStrictEqual} from 'node:assert'
import {loadProject} from './project.mjs'
import {oracle} from './host.mjs'
import {local,runVision} from './vision.mjs'

// Replay saved multimodal responses. Independently repeat builds, binding
// resolution, image checks and glyph measurements. No inference or network.
for(const project of ['sunrise','atlas']){
 const folder=fileURLToPath(new URL('../../projects/'+project+'/',import.meta.url))
 const spec=await loadProject(folder)
 const data=async name=>readFile(folder+'verified/'+name)
 const report=JSON.parse(await data('receipt.json'))
 const queue=report.attempts.flatMap((row,i)=>{
   const batch=report.batches[i]
   if(!batch)return [row.review]
   return [row.review,batch.reply]
 })
 let n=0
 const logs=[]
 const {report:result,files}=await runVision(spec,async()=>{
   const row=report.attempts[n]
   const bytes=await data('screen-'+n+'.webp')
   n++
   return {row,bytes}
 },async req=>{
   const answer=queue.shift()
   return req.schema.properties.expression?{expression:answer.edits[0].expression}:answer
 },undefined,oracle,async request=>{
   const actual=await local(request)
   const labels=actual.map(hit=>hit.labels)
   deepStrictEqual(labels,(report.attempts[n-1].overlaps??[]).map(hit=>hit.labels))
   logs.push(labels.length)
   return actual
 })
 deepStrictEqual(result.contract,report.contract)
 deepStrictEqual(result.status,'rechecked')
 deepStrictEqual(result.batches,report.batches)
 deepStrictEqual(queue.length,0)
 for(const [i,row] of result.attempts.entries())deepStrictEqual(row.decision,report.attempts[i].decision)
 for(const [name,text] of Object.entries(files))deepStrictEqual(text,(await data(name)).toString().replaceAll('\r\n','\n'))
 console.log(project,result.status,'overlapping label pairs',logs.join(' -> '))
}
