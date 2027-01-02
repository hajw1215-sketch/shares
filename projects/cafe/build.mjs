import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
export const files=['shop.html','shop.css','cart.ts','app.ts','browser-test.ts']
export async function readSources(){
  return Promise.all(files.map(async name=>(await readFile(new URL(name,import.meta.url),'utf8')).replace(/\r\n/g,'\n')))
}
export function editSources(src,choice){
  const out=src.slice()
  if(!['quantity','single'].includes(choice.amount)||!['fluid','fixed'].includes(choice.layout))throw Error('Unsupported repair')
  if(choice.amount==='quantity')out[2]=out[2].replace('return quantity?unitPrice:0','return unitPrice * quantity')
  if(choice.layout==='fluid')out[1]=out[1].replace('min-width:460px','min-width:0')
  return out
}
const hash=v=>createHash('sha256').update(v).digest('base64')
export async function compile(src){
  const {default:ts}=await import('typescript')
  const result=ts.transpileModule(src.slice(2).join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.None,newLine:ts.NewLineKind.LineFeed,removeComments:true},reportDiagnostics:true})
  if(result.diagnostics?.length)throw Error('Build failed')
  return result.outputText
}
export async function build(src){
  const script=await compile(src)
  return {script:hash(script),style:hash(src[1]),source:hash(JSON.stringify(src)),output:hash(JSON.stringify([src[0],src[1],script]))}
}
