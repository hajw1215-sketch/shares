import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {loadProject} from './project.mjs'
import {hash} from './core.mjs'
import {writeMailbox} from '../../developer/report-agent.mjs'
export async function submit(dir,project,expectedDevice,progress=console.log){
 const path=join(dir,'workspace'),id=randomUUID(),spec=await loadProject(project)
 const read=async file=>JSON.parse(await readFile(join(path,file+'.json'),'utf8'))
 const s=await read('state')
 if(!expectedDevice||s.device!==expectedDevice||!s.connected||!s.client||!s.allowed||s.job?.active||Date.now()-s.updated>10000)
   throw Error('Check the selected device, active workspace tab and workspace permission.')
 await writeMailbox(join(path,'submit.json'),{spec,id,at:Date.now(),nonce:s.nonce},true)
 const start=Date.now()
 let stage
 while(Date.now()-start<255000){
  await wait(250)
  const state=await read('state'),j=state.job
  if(state.nonce!==s.nonce||state.device!==expectedDevice)throw Error('Host or target changed.')
  if(j?.id!==id){if(Date.now()-start>16000)throw Error('No matching job');continue}
  if(j.stage!==stage){stage=j.stage;progress(j.name+' / '+stage+' / '+(j.attempts.at(-1)?.passed??'-')+' of '+j.total)}
  if(!j.active){
   if(stage!=='verified')throw Error('Trial stopped at '+stage)
   const files=await read(id+'-files')
   if(await hash(files)!==j.attempts.at(-1).source)throw Error('Source receipt mismatch')
   return {files,job:j}
  }
 }
 throw Error('Trial timed out')
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 if(process.argv.length!==5)throw Error('Usage: node tools/workspace/trial.mjs PROJECT DEVICE NEW_OUTPUT_DIRECTORY')
 const [, ,project,device,out]=process.argv
 await mkdir(out)
 const {files,job}=await submit(join(homedir(),'.shares','center'),project,device)
 for(const [name,source] of Object.entries(files))await writeFile(join(out,name),source,{flag:'wx'})
 const {id,started,deadline,...publicData}=job
 await writeFile(join(out,'receipt.json'),JSON.stringify(publicData,null,2),{flag:'wx'})
}
