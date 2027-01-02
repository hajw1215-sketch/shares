import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {loadProject} from './project.mjs'
import {applySet} from './visual.mjs'
import {previewBytes} from './screen.mjs'
import {hash,patch} from './core.mjs'
import {writeMailbox} from '../../developer/report-agent.mjs'
export function unifiedDiff({file,line,before,after}){
 return ['--- a/'+file,'+++ b/'+file,'@@ -'+line+',1 +'+line+',1 @@','-'+before,'+'+after,''].join('\n')
}
// Wait only before sending the first byte. Never replay a partially executed job.
export async function readyReceiver(read,device,parent,waitMs=90000,sleep=wait){
 const until=Date.now()+waitMs
 for(;;){
  const s=await read('state')
  if(!device||s.device!==device||!s.allowed||s.job?.active)throw Error('Check the selected device, idle workspace and permission.')
  if(parent&&(parent.nonce!==s.nonce||parent.id!==s.job?.id))throw Error('Workspace changed between captures')
  if(s.connected&&s.client&&Date.now()-s.updated<=10000){
   if(s.runner==='ready'&&s.health!=='pending')return s
   // Older receivers lack telemetry. Do not loop on a known failed cold start.
   if(!s.runner){
    if(s.job?.stage==='cancelled'&&s.job.failure==='edit'&&s.loads?.worker===0)
      throw Error('Connected, but no compiler request reached the host. Waiting for a capable receiver.')
    return s
   }
  }
  if(parent&&!s.connected)throw Error('Session lost between captures')
  if(Date.now()>=until)throw Error('Receiver not ready. No project was sent.')
  await sleep(1000)
 }
}
export async function submit(dir,project,expectedDevice,progress=console.log,parent){
 const path=join(dir,'workspace'),id=randomUUID(),spec=typeof project==='string'?await loadProject(project):project
 const read=async file=>JSON.parse(await readFile(join(path,file+'.json'),'utf8'))
 const s=await readyReceiver(read,expectedDevice,parent)
 await writeMailbox(join(path,'submit.json'),{spec,id,at:Date.now(),nonce:s.nonce,parent:parent?.id},true)
 const start=Date.now()
 let stage
 while(Date.now()-start<(spec.repair.mode==='visual'?915000:spec.repair.mode==='source'?555000:255000)){
  await wait(250)
  const state=await read('state'),j=state.job
  if(state.nonce!==s.nonce||state.device!==expectedDevice)throw Error('Host or target changed.')
  if(j?.id!==id){if(Date.now()-start>16000)throw Error('No matching job');continue}
  if(j.stage!==stage){stage=j.stage;progress(j.name+' / '+stage+' / '+(j.attempts.at(-1)?.passed??'-')+' of '+j.total)}
  if(!j.active){
   if(stage==='captured'&&['vision','react','lab'].includes(j.mode)&&spec.repair.mode===j.mode){
     const {preview}=await read(id+'-preview-0')
     const bytes=previewBytes(preview),[row]=j.attempts
     if(j.attempts.length!==1||row.source!==await hash(spec.files)||row.failures.length||
       row.canvas!==Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex'))throw Error('Capture receipt mismatch')
     return {bytes,row,parent:{id,nonce:s.nonce}}
   }
   if(stage!=='verified')throw Error('Trial stopped at '+stage+(j.failure?' ('+j.failure+')':''))
   const files=await read(id+'-files')
   if(await hash(files)!==j.attempts.at(-1).source)throw Error('Source receipt mismatch')
   if(j.mode==='source'){
     if(spec.repair.mode!=='source'||j.attempts.length!==2||!j.attempts[0].failures.length||
        j.attempts[1].passed!==spec.cases.length||await hash(spec.files)!==j.attempts[0].source||
        await hash(patch(spec.files,j.fix))!==j.attempts[1].source)throw Error('Repair history mismatch')
   }
   const screens=[]
   if(j.mode==='visual'){
     if(spec.repair.mode!=='visual'||!j.attempts.at(-1)?.screen?.passed||j.initial!==await hash(spec.files)||
       (j.rev&&await hash(applySet(spec.files,j.batch.edits))!==j.attempts[1].source))throw Error('Visual receipt mismatch')
     for(const [index,attempt] of j.attempts.entries()){
       const {preview}=await read(id+'-preview-'+index)
       const bytes=previewBytes(preview)
       if(Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex')!==attempt.screen.sha256)throw Error('Canvas receipt mismatch')
       screens.push(bytes)
     }
   }
   return {files,job:j,screens}
  }
 }
 throw Error('Trial timed out')
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 if(process.argv.length!==5)throw Error('Usage: node tools/workspace/trial.mjs PROJECT DEVICE NEW_OUTPUT_DIRECTORY')
 const [, ,project,device,out]=process.argv
 await mkdir(out)
 const spec=await loadProject(project)
 if(spec.repair.mode==='react')throw Error('Use npm run agent:react')
 if(spec.repair.mode==='vision')throw Error('Use npm run agent:vision')
 const {files,job,screens}=await submit(join(homedir(),'.shares','center'),spec,device)
 for(const [name,source] of Object.entries(files))await writeFile(join(out,name),source,{flag:'wx'})
 if(job.mode==='visual'){
   for(const [index,bytes] of screens.entries())await writeFile(join(out,'screen-'+index+'.webp'),bytes,{flag:'wx'})
   if(job.batch)await writeFile(join(out,'repair.diff'),job.batch.edits.map(unifiedDiff).join(''),{flag:'wx'})
 }
 if(job.mode==='source')await writeFile(join(out,'repair.diff'),unifiedDiff(job.fix),{flag:'wx'})
 const {id,started,deadline,...publicData}=job
 await writeFile(join(out,'receipt.json'),JSON.stringify(publicData,null,2),{flag:'wx'})
}
