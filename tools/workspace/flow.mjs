import {join,dirname,resolve} from 'node:path'
import {homedir} from 'node:os'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {importProject,sample} from './importer.mjs'
import {infer} from './lab-model.mjs'
import {hash} from './core.mjs'
import {pack,flowSpec} from './flow-build.mjs'
import {ensure} from './lab-core.mjs'
import {fixLogic,replace,failure} from './lab-repair.mjs'
import {oracle} from './host.mjs'
import {submit} from './trial.mjs'

// An explicit alternate control for quantity forms on older receivers.
// Keep the component and its expected interface inside the test project.
export function adapt(input,adapter){
 if(!adapter)return input
 ensure(Object.hasOwn(input.files,adapter.path),'Missing quantity component')
 return sample(input.entry,{...input.files,[adapter.path]:adapter.source})
}
export async function choose(contract,state,bytes,ask=infer){
 const buttons=state.fields.length===0&&state.labels.includes("Qty 2")&&state.labels.includes("Qty 4")
 ensure((buttons||state.fields.length===1)&&state.page===contract.pages[0],'Expected a quantity screen')
 const schema={type:'object',additionalProperties:false,required:['field','button','first','second'],
  properties:{field:{enum:buttons?['Quantity']:state.fields.map(x=>x.field)},button:{enum:state.labels.filter(x=>!x.startsWith('Qty '))},
    first:{type:'integer'},second:{type:'integer'}}}
 const prompt=buttons?'Read this cart. Identify the add button and choose two distinct quantities from the visible Qty buttons, smaller first. Use integers. '+contract.goal:'You are testing a pickup cart. Read the quantity input and its button. Choose two different small test quantities between 2 and 6 to test both purchase and editing. First must be smaller than second. '+contract.goal
 for(let i=0;i<2;i++){
  const pick=await ask(prompt+(i?' Try two consecutive quantities.':''),schema,bytes)
  if((buttons?pick.field==='Quantity'&&[pick.first,pick.second].every(n=>state.labels.includes('Qty '+n)):pick.field===state.fields[0].field)&&pick.button===contract.buttons[0]&&
    [pick.first,pick.second].every(n=>Number.isInteger(n)&&n>=2&&n<=6)&&pick.first<pick.second)return {...pick,buttons}
 }
 throw Error('Model could not choose a valid form test')
}
export function planFor(c,{field,button,first,second,buttons}){
 const [menu,cart,review]=c.pages,[add,next,back,edit]=c.buttons
 ensure(button===add&&[first,second,c.unit,c.fee].every(Number.isSafeInteger)&&first>=2&&first<second&&second<=6)
 const a=first*c.unit,b=second*c.unit
 const select=n=>buttons?'Qty '+n:{field,value:String(n)}
 return [
  [select(first),menu,0],[add,cart,a],[next,review,a+c.fee],[back,cart,a],
  [edit,menu,a],[select(second),menu,a],[add,cart,b],[next,review,b+c.fee]
 ].map(([action,page,expected])=>({action,page,expected,button:typeof action==='string'?action:action.field}))
}
export function assess(plan,{states,overflow}){
 const wrong=failure(states,plan)
 const page=plan.findIndex((item,i)=>{
  const s=states[i+1]
  if(s.page!==item.page)return true
  if(typeof item.action!=='string'&&!s.fields.some(f=>f.field===item.action.field&&f.value===item.action.value))return true
  return false
 })
 if(page!==-1)return 'navigation-or-input'
 if(overflow.length)return 'overflow'
 return wrong===-1?'pass':'amount'
}
export async function runFlow({good,project,device,out,entry,drill=false,buttons=false,ask,send=submit,log=console.log}){
 ensure(device&&good&&project&&out,'Usage: npm run agent:flow -- BASELINE CANDIDATE DEVICE NEW_OUTPUT [--drill]')
 const c=JSON.parse(await readFile(join(good,'flow.json'),'utf8'))
 const baseline=await importProject(good,entry,true)
 let candidate=await importProject(project,entry,true)
 ensure(baseline.entry===candidate.entry&&typeof c.goal==='string'&&c.goal.length<300)
 const adapter=buttons?{path:'src/Quantity.jsx',source:await readFile(join(good,'QtyButtons.jsx'),'utf8')}:null
 const started=Date.now(),rounds=[]
 await mkdir(out)
 let parent,plan,planHash,known,pick
 const save=(file,data)=>writeFile(join(out,file),Buffer.isBuffer(data)?data:JSON.stringify(data,null,2)+'\n',{flag:'wx'})
 async function deploy(input,stage){
  const {original,artifact,spec}=await pack(adapt(input,adapter),plan?.map(x=>x.action)??[])
  if(plan)ensure(await hash(plan)===planHash)
  const reference=buttons?await oracle(spec):null
  if(buttons)spec.repair.flow=false
  const {row,bytes,parent:next}=await send(join(homedir(),'.shares','center'),spec,device,()=>{},parent)
  parent=next
  ensure(row.source===artifact)
  if(buttons){
   const projected=reference.states.map(({tree,output,labels})=>({tree,labels,output}))
   ensure(await hash(projected)===await hash(row.interaction.states),'Legacy tree mismatch')
   // The older receiver reports tree hashes. Page names come from the matched host tree.
   row.interaction.states=reference.states
  }
  let result=plan?assess(plan,row.interaction):'discovery'
  if(known&&result==='pass'&&row.interaction.states[0].output!==known.interaction.states[0].output)result='initial-mismatch'
  const record={stage,original,artifact,digest:row.digest,canvas:row.canvas,interaction:row.interaction,result}
  await save('frame-'+rounds.length+'.webp',bytes)
  rounds.push(record)
  log(stage,result,row.interaction.states.map(s=>s.page+' '+s.output))
  return {record,bytes}
 }
 async function restore(){
  const {record}=await deploy(baseline,'rollback')
  ensure(record.result==='pass'&&known.artifact===record.artifact&&known.digest===record.digest&&
    await hash(record.interaction)===await hash(known.interaction),'Rollback unconfirmed')
 }
 const start=await deploy(baseline,'inspect')
 pick=await choose(c,start.record.interaction.states[0],start.bytes,ask)
 plan=planFor(c,pick)
 planHash=await hash(plan)
 await save('plan.json',{pick,plan,planHash})
 log('Frozen test',pick)
 known=(await deploy(baseline,'baseline')).record
 ensure(known.result==='pass','Baseline failed')
 let outcome='incomplete',dirty=false
 try{
  if(drill){
   // Exercise the same recovery path with an intentionally oversized sample.
   const sheet=Object.keys(baseline.files).find(x=>x.endsWith('.css'))
   ensure(sheet,'Drill needs a stylesheet')
   const trial=sample(baseline.entry,{...baseline.files,[sheet]:baseline.files[sheet]+'\nbutton { width: 620px; }\n'})
   dirty=true
   const {record}=await deploy(trial,'layout-drill')
   ensure(record.result==='overflow','Drill failed to expose overflow')
   await restore()
   dirty=false
  }
  for(let i=0;i<=3;i++){
   dirty=true
   const {record}=await deploy(candidate,i?'redeploy':'candidate')
   if(record.result==='pass'){
    const {record:repeat}=await deploy(candidate,'verify')
    ensure(repeat.result==='pass'&&repeat.artifact===record.artifact&&repeat.digest===record.digest&&
      await hash(repeat.interaction)===await hash(record.interaction),'Unstable replay')
    for(const [file,text] of Object.entries(candidate.files)){
     await mkdir(join(out,'fixed',dirname(file)),{recursive:true})
     await writeFile(join(out,'fixed',file),text,{flag:'wx'})
    }
    outcome='verified';dirty=false
    break
   }
   ensure(record.result==='amount'&&i<3,'No automatic correction for '+record.result)
   const input=flowSpec(candidate.entry,adapt(candidate,adapter).files,plan.map(x=>x.action))
   const local=await oracle(input)
   ensure(await hash(local.states)===await hash(record.interaction.states),'Source and bundle disagree')
   const edit=await fixLogic(input,plan,local.states,c.goal,ask,known.interaction.states[0].tree)
   ensure(edit.file!==adapter?.path)
   const revised=sample(candidate.entry,replace(candidate.files,edit))
   const packed=await pack(adapt(revised,adapter),input.repair.steps)
   const check=await oracle(packed.spec)
   const next=failure(check.states,plan)
   ensure(next===-1||next>failure(local.states,plan),'No repair progress')
   record.edit=edit
   log(edit)
   candidate=revised
  }
 }catch(error){
  if(dirty){
   outcome='rollback-unconfirmed'
   await restore()
   outcome='restored'
  }
  throw error
 }finally{
  await save('receipt.json',{outcome,buttons,planHash,rounds,elapsedMs:Date.now()-started})
 }
 return {outcome,rounds}
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 const [good,project,device,out,...flags]=process.argv.slice(2)
 await runFlow({good,project,device,out,drill:flags.includes('--drill'),buttons:flags.includes('--buttons')})
}
