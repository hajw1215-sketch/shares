// Translate only the small, checked integer formula subset, never arbitrary model text.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import ts from 'typescript'
import {loadProject} from '../workspace/project.mjs'
import {oracle} from '../workspace/host.mjs'
import {patch} from '../workspace/core.mjs'
const base=fileURLToPath(new URL('../../projects/framemint/',import.meta.url))
const check=value=>{if(!value)throw Error('Expected a verified FrameMint workspace run')}
export function integerFormula(line){
  check(/^  return [ a-z0-9()+*-]+$/.test(line))
  const src=ts.createSourceFile('rule.ts',line.trim().slice(7),ts.ScriptTarget.Latest,true)
  check(src.parseDiagnostics.length===0&&src.statements.length===1&&ts.isExpressionStatement(src.statements[0]))
  function emit(node){
    if(ts.isParenthesizedExpression(node))return emit(node.expression)
    if(ts.isIdentifier(node)&&['padding','canvas'].includes(node.text))return node.text
    if(ts.isNumericLiteral(node)&&/^[0-9]$/.test(node.text))return node.text
    check(ts.isBinaryExpression(node))
    const op=node.operatorToken.getText(src)
    check(['+','-','*'].includes(op))
    return '('+emit(node.left)+' '+op+' '+emit(node.right)+')'
  }
  return emit(src.statements[0].expression)
}
export async function generate(output,receipt){
 const j=await loadProject(base)
 const r=JSON.parse(await readFile(receipt,'utf8'))
 check(r.name===j.name && r.stage==='verified' && r.fix.file==='inset.ts' && r.fix.line===2 && r.attempts.length===2 && r.model)
 await mkdir(output,{recursive:true})
 for(const [i,files] of [j.files,patch(j.files,r.fix)].entries()){
  const answer=await oracle({...j,files})
  const passed=answer.values.filter((n,k)=>n===j.expected[k]).length
  check(answer.source===r.attempts[i].source&&answer.digest===r.attempts[i].digest&&passed===r.attempts[i].passed&&passed===(i?16:3))
  const formula=integerFormula(files['inset.ts'].split('\n')[1])
  const tests=j.cases.map(([w,p,x,y],k)=>'        if ((long)Content('+w+', '+p+') * '+y+' / '+x+' + 2 * '+p+' == '+j.expected[k]+') ++passed;').join('\n')
  await writeFile(join(output,i?'LayoutRule.cs':'Original.cs'),[
    'static class LayoutRule {',
    '    public static int Content(int canvas, int padding) {',
    '        return checked('+formula+');',
    '    }',
    '    public static int Check() {',
    '        int passed = 0;',tests,
    '        return passed;',
    '    }','}',''
  ].join('\n'))
 }
}
if(process.argv[1]&&import.meta.filename===resolve(process.argv[1]))await generate(process.argv[2],process.argv[3]||new URL('../../assets/framemint-250.json',import.meta.url))
