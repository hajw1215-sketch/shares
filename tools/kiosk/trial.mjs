import {writeMailbox} from '../../developer/report-agent.mjs'
import {randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'
import {readFile} from 'node:fs/promises'
const read=async root=>JSON.parse(await readFile(join(root,'state.json'),'utf8'))
export async function trial(dir,label,progress=console.log){
 const root=join(dir,'frame'),s=await read(root),id=randomUUID()
 if(!label||s.device!==label||!s.available||Date.now()-s.updated>10000)throw Error('Check the selected browser, its version and workspace approval')
 await writeMailbox(join(root,'request.json'),{nonce:s.nonce,id,at:Date.now()},true)
 let last=''
 for(let i=0;i<520;i++){
   await pause(250)
   const {nonce,job}=await read(root)
   if(nonce!==s.nonce)throw Error('Host changed')
   if(job?.id!==id){if(i>60)throw Error('Not accepted');continue}
   if(last!==job.stage){progress(job.stage,job.results.map(v=>v.passed));last=job.stage}
   if(last==='verified')return job
   if(!['building','first','retry','repairing'].includes(last))throw Error(last)
 }
 throw Error('No result')
}
if(process.argv[1]&&import.meta.filename===resolve(process.argv[1])){
 const job=await trial(join(homedir(),'.shares','center'),process.argv[2])
 const {id,started,expires,...summary}=job
 console.log(JSON.stringify(summary,null,2))
}
