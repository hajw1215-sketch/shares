// Only the bundled kiosk pricing example is supported. A model selects two
// arithmetic edits. Model output never becomes program text or a file name.
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import wabt from 'wabt'

export const sales=[[3,500,250],[1,700,900],[2,450,0],[0,650,125],[1,360,360],[5,120,5],[0,0,0],[12,499,60]]
export const reference=([q,u,d])=>Math.max(0,q*u-d)
const extra=Array.from({length:64},(_,i)=>[i%9,99+i*3,i*19])
let toolkit
async function build(source){
  const api=await (toolkit??=wabt())
  const module=api.parseWat('quote.wat',source)
  try{
    module.validate()
    const bytes=Buffer.from(module.toBinary({write_debug_names:false}).buffer)
    const digest=createHash('sha256').update(bytes).digest('hex')
    return {source,digest,bytes:bytes.toString('base64')}
  }finally{module.destroy()}
}
export async function checkoutBuild(version){
  if(!['first','baseline'].includes(version))throw Error('Unknown fixture')
  const name=version==='first'?'kiosk.broken.wat':'kiosk.baseline.wat'
  return build(await readFile(new URL('../examples/'+name,import.meta.url),'utf8'))
}
export function runPrices(artifact,tests=sales){
  const {quote}=new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(artifact.bytes,'base64'))).exports
  return tests.map(inputs=>quote(...inputs))
}
export async function patch(source,edit){
  if(!['add','sub'].includes(edit?.op)||typeof edit.floor!=='boolean')throw Error('Unknown price edit')
  const expr=source.match(/\(i32\.add \(i32\.mul \(local\.get \$qty\) \(local\.get \$unitCents\)\)\s+\(local\.get \$discountCents\)\)/)?.[0]
  if(!expr)throw Error('Unexpected fixture')
  const adjusted=expr.replace('i32.add','i32.'+edit.op)
  const result=edit.floor?'(local $net i32)\n    (local.set $net '+adjusted+')\n    (select (local.get $net) (i32.const 0) (i32.gt_s (local.get $net) (i32.const 0)))':adjusted
  return build(source.replace(expr,()=>result))
}
export async function repair(initial,actual,engine,signal){
  const evidence=sales.map((args,i)=>({args,actual:actual[i],expected:reference(args)})).filter(v=>v.actual!==v.expected)
  if(!evidence.length)throw Error('No failing case')
  const local=engine?.list.find(p=>['llama','ollama'].includes(p.id)&&!p.cloud&&!p.image)
  const options=[]
  if(local){
    try{
      const input='Repair the checkout function. Inputs: quantity, unit cents, discount cents. Apply the discount once. The minimum total is zero. Current source:\n'+initial.source+
        '\nFailed tests from the second computer:\n'+JSON.stringify(evidence)+
        '\nChoose op "add" or "sub" for the discount, and floor true or false to clamp negative totals to zero. Return only JSON with fields op and floor.'
      const reply=await engine.prepare({provider:local.id,mode:'chat',input,lang:'en'},false)(AbortSignal.any([signal,AbortSignal.timeout(30000)]))
      const choice=JSON.parse(reply.text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,''))
      if(Object.keys(choice).length===2)options.push({choice,method:'local-model'})
    }catch{}
  }
  // If the model is absent or its edit fails, search the bounded edit space.
  for(const op of ['add','sub'])for(const floor of [false,true])options.push({choice:{op,floor},method:'bounded-search'})
  const tests=[...sales,...extra]
  for(const {choice,method} of options){
    signal.throwIfAborted()
    let artifact
    try{artifact=await patch(initial.source,choice)}catch{continue}
    if(runPrices(artifact,tests).every((n,i)=>n===reference(tests[i]))){
      return {artifact,method,checks:tests.length,edit:{op:choice.op,floor:choice.floor}}
    }
  }
  throw Error('All candidates rejected')
}
