import ts from 'typescript'
import {patch,validate,hash} from './core.mjs'
import {locate} from './source.mjs'
import {validateRegions} from './screen.mjs'

const guard=(x,reason='Invalid visual project')=>{if(!x)throw Error(reason)}
export const accepts=(v,expected)=>expected===null||v===expected
// Project-defined 416 x 520 canvas. Coordinates may reference an integer
// result by index. No DOM selectors, CSS, scripts, fonts or asset URLs.
export function bindings(layers,count){
 const used=new Set()
 guard(Array.isArray(layers)&&layers.length>=1&&layers.length<=64)
 for(const layer of layers){
   guard(Array.isArray(layer)&&layer.length===6)
   const [kind,color,x,y,w,h]=layer
   guard(['rect','text'].includes(kind)&&typeof color==='string'&&/^#[a-f0-9]{6}$/i.test(color))
   if(kind==='text')guard(typeof h==='string'&&h.length>0&&h.length<=48&&!/[\x00-\x1f]/.test(h))
   for(const n of (kind==='rect'?[x,y,w,h]:[x,y,w])){
     if(Number.isSafeInteger(n)&&Math.abs(n)<=4096)continue
     guard(typeof n==='string'&&/^\$(0|[1-9]\d{0,2})$/.test(n)&&Number(n.slice(1))<count)
     used.add(Number(n.slice(1)))
   }
 }
 guard(used.size)
 return used
}
export function checkVisual(j){
 const {requirements,regions,holdout=[],renderer}=j.repair
 guard(!j.change&&['poster','bars','canvas'].includes(renderer))
 const used=renderer==='canvas'?bindings(j.repair.layers,j.cases.length):null
 if(renderer==='poster')guard(j.name==='Afterglow'&&/^export const title = "[A-Z ]{1,18}"\s*$/.test(j.files['event.ts']))
 validateRegions(regions)
 guard(Array.isArray(holdout)&&holdout.every(t=>Number.isSafeInteger(t.expected)))
 validate({...j,cases:[...j.cases,...holdout.map(t=>t.args)]})
 guard(Array.isArray(requirements)&&requirements.length>0&&requirements.length<=6)
 for(const [i,v] of j.expected.entries()){
   if(v!==null)continue
   guard((used?used.has(i):i<(renderer==='poster'?1:6))&&requirements.some(r=>r.tests.includes(i)&&r.regions?.length))
 }
 for(const r of requirements){
   guard(typeof r.task==='string'&&r.task.trim()&&r.task.length<400)
   guard(Array.isArray(r.tests)&&r.tests.length>0&&r.tests.every(i=>Number.isInteger(i)&&i>=0&&i<j.cases.length))
   guard(!r.regions||Array.isArray(r.regions)&&r.regions.every(i=>Number.isInteger(i)&&i>=0&&i<regions.length))
 }
}

// Vary one expression at a time inside the local VM. These diagnostic
// builds never go to the receiver. No repair location is in the manifest.
export async function trace(j,observed,oracle,signal){
 const candidates=[]
 for(const [file,source] of Object.entries(j.files)){
   const tree=ts.createSourceFile(file,source,ts.ScriptTarget.ES2020,true)
   for(const fn of tree.statements){
     if(!ts.isFunctionDeclaration(fn)||!fn.name||!fn.body||fn.name.text==='solve')continue
     const args=fn.parameters.map(p=>p.name.getText())
     for(const stmt of fn.body.statements){
       let name,expr
       if(ts.isReturnStatement(stmt)){name=fn.name.text;expr=stmt.expression}
       if(ts.isVariableStatement(stmt)&&stmt.declarationList.declarations.length===1&&(stmt.declarationList.flags&ts.NodeFlags.Const)){
         const d=stmt.declarationList.declarations[0]
         name=d.name.getText()
         expr=d.initializer
       }
       if(!expr||!name||stmt.getText().includes('\n'))continue
       const line=tree.getLineAndCharacterOfPosition(stmt.getStart()).line+1
       const before=source.split('\n')[line-1]
       if(before.trim()!==stmt.getText())continue
       candidates.push({file,name,line,before,args,code:fn.getText(),original:expr.getText()})
     }
   }
 }
 guard(candidates.length>0&&candidates.length<=16,'Check the number of editable expressions')
 const found=[]
 for(const candidate of candidates){
   signal.throwIfAborted()
   try{
     const {file,line,before,name}=candidate
     const probe=locate(j.files,{target:name,expression:'104729',diagnosis:'Local dependency probe'}).edit
     guard(probe.file===file&&probe.line===line&&probe.before===before)
     const files=patch(j.files,probe)
     const out=await oracle({files,cases:j.cases,entry:j.entry})
     const rows=observed.flatMap((v,i)=>out.values[i]===v?[]:[i])
     if(rows.length)found.push({...candidate,rows})
   }catch{signal.throwIfAborted()}
 }
 return found
}
export function applySet(files,edits){
 guard(edits.length>0&&edits.length<=6)
 const keys=new Set()
 let next={...files}
 for(const edit of edits){
   const k=edit.file+'#'+edit.line
   guard(!keys.has(k),'Duplicate location')
   keys.add(k)
   next=patch(next,edit)
 }
 return next
}

function prompt(item,task,examples,screen,attempt,feedback){
 const intro=attempt===1?'Repair calculation. ':'Repair TypeScript. '
 const context=screen.observations.map(o=>o.label+' '+o.count+' pixels ('+(o.passed?'pass':'fail')+')').join(', ')
 if(attempt===2){
   const masked=item.code.replace(item.before,item.before.replace(item.original,'___'))
   return intro+task+'\n'+masked+'\n'+context+'\nComplete the blank with a new TypeScript expression. Return only JSON with expression.'
 }
 return intro+task+'\n'+item.code+'\nDevice screen: '+context+
   '\nObserved tests (arguments, actual, expected): '+JSON.stringify(examples.slice(0,4))+
   '\n'+feedback+'\nReplace the expression '+item.original+' in '+item.name+'. Write an expression using the function variables. No statement or assignment.'
}

export async function plan(j,observed,screen,engine,oracle,signal,notify=async()=>{}){
 checkVisual(j)
 const provider=engine?.list?.find(p=>p.id==='llama'&&!p.cloud&&!p.image)
 guard(provider,'Local model missing')
 const targets=await trace(j,observed,oracle,signal)
 const edits=[],decisions=[],rejections=[]
 let current=observed
 for(const group of j.repair.requirements){
   signal.throwIfAborted()
   const failed=group.tests.filter(i=>!accepts(current[i],j.expected[i]))
   const badVisual=group.regions?.some(i=>!screen.observations[i].passed)
   if(!failed.length&&!badVisual)continue
   const affected=failed.length?failed:group.tests
   const candidates=targets.filter(t=>affected.every(i=>t.rows.includes(i))&&!edits.some(e=>e.file===t.file&&e.line===t.line))
   guard(candidates.length===1,'Provide isolated failing cases for a unique expression')
   const item=candidates[0]
   const examples=[...new Set([...failed,...group.tests])].map(i=>[j.cases[i],current[i],j.expected[i]??'visual only'])
   let feedback='',done=false
   for(let idx=0;idx<3;idx++){
     signal.throwIfAborted()
     const input=prompt(item,group.task,examples,screen,idx,feedback)
     guard(input.length<=4000,'Prompt too large')
     const {text}=await engine.prepare({provider:provider.id,mode:'chat',lang:'en',input})(
       AbortSignal.any([signal,AbortSignal.timeout(90000)]))
     signal.throwIfAborted()
     let reason='Provide a different valid expression in scope.'
     try{
       const reply=JSON.parse(text)
       const expression=reply.expression.trim().replace(/^return\s+/,'').replace(/;$/,'')
       const edit=locate(j.files,{target:item.name,expression,diagnosis:'Visual repair'}).edit
       guard(edit.file===item.file&&edit.line===item.line)
       const files=applySet(j.files,[...edits,edit])
       const {values}=await oracle({files,entry:j.entry,cases:j.cases})
       signal.throwIfAborted()
       const miss=values.findIndex((val,i)=>!accepts(val,j.expected[i])&&(group.tests.includes(i)||current[i]===j.expected[i]))
       if(miss<0){
         edits.push(edit)
         decisions.push({target:item.name,affected:item.rows,trigger:failed.length?'test':'screen',proposal:reply})
         current=values;done=true
         break
       }
       reason='Still failing: '+JSON.stringify(j.cases[miss])+' got '+values[miss]+', expected '+j.expected[miss]
     }catch{signal.throwIfAborted()}
     feedback='Attempt '+(idx+1)+' rejected. '+reason
     rejections.push({target:item.name,reason,proposal:text.slice(0,320)})
     await notify({target:item.name,attempt:idx+1,reason,proposal:text.slice(0,250),changes:edits.length})
   }
   guard(done,'No passing model edit for '+item.name)
   await notify({target:item.name,changes:edits.length})
 }
 signal.throwIfAborted()
 const files=applySet(j.files,edits)
 const more=j.repair.holdout??[]
 const cases=[...j.cases,...more.map(t=>t.args)]
 const expected=[...j.expected,...more.map(t=>t.expected)]
 const build=await oracle({files,entry:j.entry,cases})
 signal.throwIfAborted()
 guard(build.values.length===expected.length&&build.values.every((v,i)=>accepts(v,expected[i])),'Combined checks failed')
 return {edits,decisions,rejections,checks:expected.filter(x=>x!==null).length,model:provider.model,source:await hash(files)}
}
