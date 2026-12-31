import ts from 'typescript'
import {patch,validate} from './core.mjs'

export function promptFor(j,files,values,feedback=''){
 const observations=values.map((actual,i)=>({args:j.cases[i],actual,expected:j.expected[i]})).sort((a,b)=>a.args.length-b.args.length)
 const fails=observations.filter(x=>x.actual!==x.expected)
 if(!fails.length)throw Error('Nothing to repair')
 const samples=[...fails.slice(0,2),...observations.filter(x=>x.actual===x.expected).slice(0,1)]
 return 'Debug TypeScript. '+j.repair.task+'\n'+Object.entries(files).map(([k,v])=>k+'\n'+v).join('\n')+
   '\nBrowser results: '+JSON.stringify(samples)+'\n'+feedback+
   '\nFind the incorrect expression. Return its target name and a new expression that works for all inputs.'
}

const check=(ok,msg='invalid edit')=>{if(!ok)throw Error(msg)}
const math=new Set('min max round ceil floor abs trunc sign sqrt pow'.split(' '))
const binary=new Set('+ - * / % ** < > <= >= === !== && ||'.split(' '))

// Accept a small pure expression language inside one existing statement.
// The worker VM remains the execution boundary, even after these checks.
function expression(node,scope,depth=0){
 check(node&&depth<24)
 const next=n=>expression(n,scope,depth+1)
 if(ts.isIdentifier(node))return check(scope.has(node.text),'out of scope')
 if(ts.isNumericLiteral(node))return check(Number.isFinite(Number(node.text)))
 if(ts.isParenthesizedExpression(node))return next(node.expression)
 if(ts.isPrefixUnaryExpression(node)){
   check([ts.SyntaxKind.MinusToken,ts.SyntaxKind.PlusToken,ts.SyntaxKind.ExclamationToken].includes(node.operator))
   return next(node.operand)
 }
 if(ts.isBinaryExpression(node)){
   check(binary.has(node.operatorToken.getText()))
   next(node.left);return next(node.right)
 }
 if(ts.isConditionalExpression(node)){
   next(node.condition);next(node.whenTrue);return next(node.whenFalse)
 }
 if(ts.isPropertyAccessExpression(node)&&node.name.text==='length')return next(node.expression)
 if(ts.isArrayLiteralExpression(node)){
   check(node.elements.length===1&&ts.isSpreadElement(node.elements[0]))
   return next(node.elements[0].expression)
 }
 if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)){
   const member=node.expression,owner=member.expression.getText(),key=member.name.text
   check(!node.typeArguments&&!scope.has(owner)&&((owner==='Math'&&math.has(key))||
      (owner==='Array'&&key==='from'&&node.arguments.length===1)))
   return node.arguments.forEach(next)
 }
 throw Error('unsupported expression')
}
function parse(text){
 const tree=ts.createSourceFile('edit.ts',text,ts.ScriptTarget.ES2020,true)
 check(!tree.parseDiagnostics.length)
 return tree
}
function statement(node){
 if(ts.isReturnStatement(node))return ['return',node.expression]
 check(ts.isVariableStatement(node)&&!node.modifiers)
 const list=node.declarationList
 check(list.flags&ts.NodeFlags.Const&&list.declarations.length===1)
 const d=list.declarations[0]
 check(ts.isIdentifier(d.name))
 return [d.name.text,d.initializer]
}
function key(text){
 const src=parse(text)
 check(src.statements.length===1)
 const stmt=src.statements[0]
 statement(stmt)
 return ts.createPrinter({removeComments:true}).printNode(ts.EmitHint.Unspecified,stmt,src)
}
export function sourceEdit(files,reply){
 const {diagnosis,before,after}=reply
 check(Object.keys(reply).sort().join()==='after,before,diagnosis')
 check([diagnosis,before,after].every((v,i)=>typeof v==='string'&&v.trim()&&v.length<=(i?280:900)&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(v)))
 check(!/\/\*|\/\/|\\/.test(after))
 const old=key(before),replacement=parse(after.trim())
 check(replacement.statements.length===1)
 check(old!==key(after),'unchanged statement')
 const [name,value]=statement(replacement.statements[0])
 const matches=[]
 for(const [file,source] of Object.entries(files)){
   const tree=parse(source)
   for(const fn of tree.statements){
     if(!ts.isFunctionDeclaration(fn)||!fn.body)continue
     const locals=new Set(fn.parameters.map(p=>p.name.getText()))
     for(const stmt of fn.body.statements){
       const line=tree.getLineAndCharacterOfPosition(stmt.getStart()).line
       const original=source.split('\n')[line]
       if((ts.isVariableStatement(stmt)||ts.isReturnStatement(stmt))&&original.trim()===stmt.getText()){
         let match=false
         try{match=old===key(original)}catch{}
         if(match){
           const [originalName,originalValue]=statement(stmt)
           check(originalName===name&&originalValue)
           expression(value,locals)
           // Keep the declaration, type and formatting of the original statement.
           const fixed=original.slice(0,originalValue.getStart()-tree.getPositionOfLineAndCharacter(line,0))+value.getText()+(original.trimEnd().endsWith(';')?';':'')
           matches.push({file,line:line+1,before:original,after:fixed})
         }
       }
       if(ts.isVariableStatement(stmt))for(const v of stmt.declarationList.declarations)locals.add(v.name.getText())
     }
   }
 }
 check(matches.length===1,'copy one unique original statement')
 return {edit:matches[0],diagnosis}
}

// Resolve a model-selected local name or a named function return. No line
// hint or list of candidate expressions is provided to the model.
export function locate(files,reply){
 const {target,expression:expr,diagnosis}=reply
 check(Object.keys(reply).sort().join()==='diagnosis,expression,target')
 check(typeof target==='string'&&/^[A-Za-z_$][\w$]*$/.test(target))
 check(typeof expr==='string'&&expr.trim()&&expr.length<=220&&!/[;\r\n]/.test(expr))
 const hit=focus(files,target)
 return sourceEdit(files,{before:hit.before,after:hit.prefix+expr,diagnosis})
}

function focus(files,target){
 const hits=[]
 for(const code of Object.values(files)){
   const tree=parse(code)
   for(const fn of tree.statements){
     if(!ts.isFunctionDeclaration(fn)||!fn.body)continue
     for(const stmt of fn.body.statements){
       if(!ts.isReturnStatement(stmt)&&!ts.isVariableStatement(stmt))continue
       let name
       try{[name]=statement(stmt)}catch{continue}
       if((name==='return'?fn.name?.text:name)!==target)continue
       hits.push({before:stmt.getText(),prefix:name==='return'?'return ':'const '+name+' = ',source:fn.getText()})
     }
   }
 }
 check(hits.length===1,'ambiguous target')
 return hits[0]
}

// A small model sometimes echoes the old expression in its structured field,
// while supplying an exact, quoted subexpression change in the diagnosis.
// Accept a single unambiguous pair only. The same parser and tests still apply.
export function normalizeProposal(files,raw){
 const original=raw.expression
 if(typeof original!=='string'||typeof raw.diagnosis!=='string')return raw
 const rhs=original.trim().replace(/^return\s+/,'').replace(/;$/,'')
 const normalized={...raw,expression:rhs}
 const hit=focus(files,raw.target)
 if(key(hit.before)!==key(hit.prefix+rhs))return normalized
 const pairs=[...raw.diagnosis.matchAll(/\buse `([^`\r\n]+)` instead of `([^`\r\n]+)`/gi)]
 if(pairs.length!==1)return normalized
 const [,replacement,old]=pairs[0]
 const parsed=parse(rhs)
 const nodes=[]
 const visit=node=>{
   if(ts.isExpression(node)&&node.getText()===old)nodes.push(node)
   node.forEachChild(visit)
 }
 visit(parsed)
 if(nodes.length!==1)return normalized
 const node=nodes[0]
 normalized.expression=rhs.slice(0,node.getStart())+replacement+rhs.slice(node.getEnd())
 return normalized
}

export async function generateRepair(engine,j,files,observed,signal,oracle,onReject=()=>{}){
 const provider=engine?.list?.find(p=>p.id==='llama'&&!p.image&&!p.cloud)
 check(provider,'local model required')
 const rejected=[]
 let feedback='',selected
 for(let i=0;i<3;i++){
   signal.throwIfAborted()
   // A small model can locate the defect but echo the input. On the
   // second attempt isolate the function it chose and regenerate the RHS.
   const focused=i===1&&selected
   const bad=observed.findIndex((actual,k)=>j.expected[k]!==actual)
   const input=focused?'Repair calculation. '+j.repair.task+'\n'+selected.source+
     '\nThe statement '+selected.before+' failed for input '+JSON.stringify(j.cases[bad])+
     ': got '+observed[bad]+', expected '+j.expected[bad]+'.\n'+feedback+
     '\nWrite a different calculation. Return only the expression for '+selected.target+' and a short diagnosis.':
     promptFor(j,files,observed,feedback)
   check(input.length<=4000,'project too large')
   const {text}=await engine.prepare({provider:provider.id,mode:'chat',lang:'en',input},false)(
     AbortSignal.any([signal,AbortSignal.timeout(165000)]))
   signal.throwIfAborted()
   let proposal,echoedReturn=false
   let critique='Choose an existing unique variable name and supply only a valid replacement expression with in-scope variables.'
   try{
     proposal=JSON.parse(text)
     echoedReturn=/^return\s+/.test(proposal?.expression??'')
     if(focused)proposal.target=selected.target
     if(i===0&&typeof proposal.target==='string')selected={target:proposal.target,...focus(files,proposal.target)}
     // Preserve the response for independent replay of any normalization.
     const raw=proposal
     proposal=normalizeProposal(files,raw)
     const {edit,diagnosis}=locate(files,proposal)
     const next=patch(files,edit)
     validate({...j,files:next})
     const hidden=j.repair.holdout||[]
     const cases=[...j.cases,...hidden.map(t=>t.args)]
     const expected=[...j.expected,...hidden.map(t=>t.expected)]
     const result=await oracle({files:next,cases,entry:j.entry})
     signal.throwIfAborted()
     const at=expected.findIndex((n,k)=>result.values[k]!==n)
     if(at<0&&result.values.length===expected.length)
       return {edit,diagnosis,proposal,raw,model:provider.model,checks:cases.length,rejected}
     critique=at>=0&&at<j.cases.length?
       'This still fails for '+JSON.stringify(cases[at])+', got '+result.values[at]+', need '+expected[at]+'.':
       'This fails independent tests. Generalize beyond the examples.'
   }catch(error){
     signal.throwIfAborted()
     if(error.message==='out of scope')critique='A variable is not in scope. Inline its calculation using the available function parameters.'
     if(error.message==='unchanged statement'&&!echoedReturn)
       critique='Your before and after have identical code. Change the calculation. Compare related expressions in all files.'
   }
   rejected.push(critique)
   await onReject({reason:critique,proposal:text.slice(0,450)})
   feedback='Attempt '+(i+1)+' rejected. '+critique
   if(!selected&&!critique.includes('identical code'))feedback+='\nRejected patch: '+text.slice(0,300)
   if(i===1)feedback+='\nTry a different expression. Do not repeat either rejected answer.'
 }
 throw Error('No verified model edit')
}
