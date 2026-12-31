import {join,dirname,resolve} from 'node:path'
import {homedir} from 'node:os'
import {mkdir,writeFile} from 'node:fs/promises'
import {importProject,sample} from './importer.mjs'
import {submit} from './trial.mjs'
import {design} from './lab-model.mjs'
import {repair,failure} from './lab-repair.mjs'
import {ensure} from './lab-core.mjs'
import {hash} from './core.mjs'

export async function runImport({project,entry,device,goal,out,send=submit,ask,progress=console.log}){
 ensure(device&&goal?.trim()&&goal.length<=360&&out,'Usage: npm run agent:import -- DIRECTORY DEVICE NEW_OUTPUT "RULES" [ENTRY]')
 let spec=await importProject(project,entry),parent
 await mkdir(out)
 const started=Date.now()
 const save=(file,data)=>writeFile(join(out,file),data,{flag:'wx'})
 const rounds=[]
 async function capture(){
  const result=await send(join(homedir(),'.shares','center'),spec,device,progress,parent)
  parent=result.parent
  await save('frame-'+rounds.length+'.webp',result.bytes)
  const {source,digest,interaction,canvas}=result.row
  rounds.push({source,digest,interaction,canvas})
  progress({outputs:interaction.states.map(x=>x.output),overflow:interaction.overflow.length})
  return result
 }
 const first=await capture()
 const initial=first.row.interaction.states[0]
 const plan=await design(goal,initial,first.bytes,ask)
 progress(plan)
 const planHash=await hash(plan)
 await save('plan.json',JSON.stringify(plan,null,2))
 spec=sample(spec.entry,spec.files,plan.map(x=>x.button))
 let confirmed=false
 for(let i=0;i<6;i++){
  const {row}=await capture()
  const {states,overflow}=row.interaction
  ensure(await hash(plan)===planHash&&states[0].output===initial.output,'Changed baseline')
  if(failure(states,plan)===-1&&!overflow.length){
   if(confirmed){
    const prev=rounds.at(-2)
    ensure(prev.source===row.source&&prev.digest===row.digest&&JSON.stringify(prev.interaction)===JSON.stringify(row.interaction),'Unstable replay')
    for(const [path,text] of Object.entries(spec.files)){
     await mkdir(join(out,'fixed',dirname(path)),{recursive:true})
     await save(join('fixed',path),text)
    }
    const receipt={entry:spec.entry,goal,planHash,plan,rounds,elapsedMs:Date.now()-started}
    await save('receipt.json',JSON.stringify(receipt,null,2))
    progress('Verified twice on the selected receiver')
    return receipt
   }
   confirmed=true
   continue
  }
  ensure(!confirmed&&i<4,'Unstable or exhausted test')
  const {edits,next}=await repair(spec,plan,row.interaction,goal,ask)
  progress(edits)
  rounds.at(-1).edits=edits
  await save('patch-'+i+'.json',JSON.stringify(edits,null,2))
  spec=next
 }
 throw Error('No verified output')
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 const [project,device,out,goal,entry]=process.argv.slice(2)
 await runImport({project,device,out,goal,entry})
}
