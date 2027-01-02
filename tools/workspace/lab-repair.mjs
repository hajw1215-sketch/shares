import ts from 'typescript'
import {sample} from './importer.mjs'
import {ensure} from './lab-core.mjs'
import {fill,infer} from './lab-model.mjs'
import {oracle} from './host.mjs'

export function failure(states,plan){
 ensure(states.length===plan.length+1,'Incomplete interaction')
 return plan.findIndex((x,i)=>String(x.expected)!==states[i+1].output)
}
export function replace(files,edit){
 const {file,offset,before,after}=edit,source=files[file]
 ensure(Object.hasOwn(files,file)&&Number.isInteger(offset)&&offset>=0&&source.slice(offset,offset+before.length)===before&&before!==after,'Stale patch')
 return {...files,[file]:source.slice(0,offset)+after+source.slice(offset+before.length)}
}
export function targets(files,label){
 const handlers=[],returns=[]
 for(const [file,source] of Object.entries(files)){
  if(file.endsWith('.css'))continue
  const root=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true)
  function site(node,context,params){
   return {file,offset:node.getStart(),before:node.getText(),context:context.getText().slice(0,480),params}
  }
  function visit(n){
   if(ts.isArrowFunction(n)&&ts.isVariableDeclaration(n.parent)&&n.parameters.length&&!ts.isBlock(n.body)){
    returns.push(site(n.body,n.parent,n.parameters.map(p=>p.name.getText())))
   }
   if(ts.isFunctionDeclaration(n)&&n.body&&n.parameters.length){
    for(const x of n.body.statements)if(ts.isReturnStatement(x)&&x.expression){
     returns.push(site(x.expression,n,n.parameters.map(p=>p.name.getText())))
    }
   }
   if(ts.isJsxElement(n)&&n.openingElement.tagName.getText()==='button'&&n.children.map(x=>x.getText()).join('').trim()===label){
    const click=n.openingElement.attributes.properties.find(a=>a.name?.getText()==='onClick')?.initializer?.expression
    if(click&&ts.isArrowFunction(click)&&ts.isCallExpression(click.body)&&click.body.arguments.length===1){
     // Preserve references in inline state updates. Never substitute a
     // constant for a state-dependent call or arithmetic expression.
     const arg=click.body.arguments[0]
     const names=new Set()
     function collect(expr){
      if(ts.isIdentifier(expr))names.add(expr.text)
      ts.forEachChild(expr,collect)
     }
     collect(arg)
     if(numeric(arg.getText(),[...names]))handlers.push(site(arg,n,[...names]))
    }
   }
   ts.forEachChild(n,visit)
  }
  visit(root)
 }
 return [...returns,...handlers].filter(x=>x.before.length<=160).slice(0,16)
}
export function numeric(text,params){
 if(!params.length)return /^-?\d{1,8}$/.test(text)
 if(!/^[\w$ +*/%()-]{1,96}$/.test(text))return false
 const root=ts.createSourceFile('edit.ts','('+text+')',ts.ScriptTarget.Latest,true)
 const allow=[ts.SyntaxKind.PlusToken,ts.SyntaxKind.MinusToken,ts.SyntaxKind.AsteriskToken,ts.SyntaxKind.SlashToken,ts.SyntaxKind.PercentToken]
 const names=new Set()
 function valid(n){
  if(ts.isParenthesizedExpression(n))return valid(n.expression)
  if(ts.isIdentifier(n)){names.add(n.text);return params.includes(n.text)}
  if(ts.isNumericLiteral(n))return true
  return ts.isBinaryExpression(n)&&allow.includes(n.operatorToken.kind)&&valid(n.left)&&valid(n.right)
 }
 return !root.parseDiagnostics.length&&root.statements.length===1&&valid(root.statements[0].expression)&&params.every(p=>names.has(p))
}
export async function fixLogic(spec,plan,states,goal,ask,initialTree=states[0].tree){
 const i=failure(states,plan),step=plan[i],prefix=plan.slice(0,i+1)
 const run=async edit=>{
  const input=sample(spec.entry,replace(spec.files,edit))
  input.repair={...spec.repair,steps:prefix.map(x=>x.action??x.button)}
  return (await oracle(input)).states
 }
 for(const site of targets(spec.files,step.button)){
  const {context,params,...loc}=site
  // Confirm the expression actually influences this failing transition.
  if(loc.before==='8191')continue
  const probe=await run({...loc,after:'8191'}).catch(()=>null)
  if(!probe||probe.at(-1).output===states[i+1].output||failure(probe,prefix)!==i)continue
  const prompt='Debug this React source. Rules: '+goal+'\nBefore '+step.button+' the output was '+states[i].output+
    '. Actual after click '+states[i+1].output+', expected '+step.expected+'. Fault localized to '+loc.file+':\n'+context+
    '\nReplace only the expression "'+loc.before+'". '+(params.length?'Use all of '+params.join(', ')+' in a simple arithmetic expression. Generalize to other inputs. No hardcoded answer.':'Supply the correct integer argument only.')+
    ' Return only the expression without return or semicolon.'
  let rejected=''
  for(let retry=0;retry<2;retry++){
   const after=await fill(prompt+rejected,ask)
   const edit={...loc,after}
   if(after!==loc.before&&numeric(after,params)){
    const test=await run(edit).catch(()=>null)
    if(test&&failure(test,prefix)<0&&test[0].tree===initialTree)return edit
   }
   rejected='\nThis candidate failed the tests: '+after+'. Try another expression.'
  }
 }
 throw Error('No validated logic patch')
}
async function fixWidth(files,issue,ask){
 for(const [file,source] of Object.entries(files)){
  if(!file.endsWith('.css'))continue
  for(const match of source.matchAll(/(?:^|[;{])\s*width\s*:\s*(\d+px)\b/g)){
   const before=match[1]
   if(parseInt(before)!==issue.width)continue
   const offset=match.index+match[0].lastIndexOf(before)
   const prompt='Repair CSS for a '+issue.tag+'. Its width '+before+' overflows a padded container of outer width '+issue.available+
    'px. Fill the entire available inner width responsively at any viewport. Provide only a CSS percentage value to replace '+before+'.'
   const schema={type:'object',properties:{percentage:{type:'integer',minimum:1,maximum:100}},required:['percentage'],additionalProperties:false}
   const {percentage}=await (ask??infer)(prompt+' Return an integer, without units.',schema)
   ensure(Number.isInteger(percentage)&&percentage>=1&&percentage<=100,'Invalid responsive width')
   const after=percentage+'%'
   return {file,offset,before,after}
  }
 }
 throw Error('No matching fixed width')
}
export async function repair(spec,plan,interaction,goal,ask){
 const {states,overflow}=interaction,edits=[]
 if(failure(states,plan)>=0)edits.push(await fixLogic(spec,plan,states,goal,ask))
 if(overflow.length)edits.push(await fixWidth(spec.files,overflow[0],ask))
 const files=edits.reduce(replace,spec.files)
 const next=sample(spec.entry,files,plan.map(x=>x.button))
 const local=await oracle(next)
 const first=failure(states,plan),second=failure(local.states,plan)
 ensure(second<0||first>=0&&second>first,'Regression or no progress')
 return {edits,next}
}
