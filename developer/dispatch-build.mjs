import {evaluate,pins,schedule} from '../docs/dispatch-worker.js'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'

const names=['planner.ts','orders.ts','policy.ts']
export async function sources(){
  return Object.fromEntries(await Promise.all(names.map(async n=>[n,await readFile(new URL('../projects/dispatch/'+n,import.meta.url),'utf8')])))
}
export async function compileDispatch(files){
  const asc=await import('assemblyscript/asc')
  let bytes
  const {error,stderr}=await asc.main(['planner.ts','--runtime','stub','--noAssert','--use','abort=','--optimize','--outFile','dispatch.wasm'],{
    readFile:path=>names.includes(path)?files[path]:null,
    writeFile:(path,data)=>{if(path==='dispatch.wasm')bytes=Buffer.from(data)},
    listFiles:()=>[]
  })
  if(error||!bytes||bytes.length>8192)throw Error('Dispatch build failed '+stderr.toString().slice(0,500))
  const digest=createHash('sha256').update(bytes).digest('hex')
  return {digest,bytes:bytes.toString('base64')}
}
export function applyEdits(files,{profit,boundary}){
  if(!['add','subtract'].includes(profit)||!['strict','inclusive'].includes(boundary))throw Error('Invalid edit')
  let source=files['policy.ts']
  if(profit==='subtract')source=source.replace('fee + cost','fee - cost')
  if(boundary==='inclusive')source=source.replace('turnaround < start','turnaround <= start')
  return {...files,'policy.ts':source}
}

export async function repairDispatch(files,observed,engine,signal){
  if(!observed.failed.length)throw Error('No regression')
  const local=engine?.list.find(p=>!p.cloud&&!p.image&&['llama','ollama'].includes(p.id))
  const proposals=[]
  if(local){
    try{
      const cases=observed.failed.map(([i,actual,expected])=>({orders:schedule(i)[1],turnaround:schedule(i)[0],actual,expected}))
      const input='Repair a weighted interval planner. Each order is [start,end,fee,cost]. Maximize net revenue (fee less operating cost). A next job can start exactly at end plus turnaround. '+files['policy.ts']+
        ' Failed cases: '+JSON.stringify(cases)+
        ' Return JSON only with two fields. For profit choose add or subtract. For boundary choose strict or inclusive.'
      for(let attempt=0;attempt<2;attempt++){
        try{
          const {text}=await engine.prepare({provider:local.id,mode:'chat',input:input+(attempt?' Reply as one JSON object with keys profit and boundary only. Do not include explanations.':''),lang:'en'},false)(AbortSignal.any([signal,AbortSignal.timeout(25000)]))
          const edit=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1))
          if(Object.keys(edit).length===2){
            applyEdits(files,edit)
            proposals.push({edit,method:'local-model'})
            break
          }
        }catch{signal.throwIfAborted()}
      }
    }catch{}
  }
  for(const profit of ['add','subtract'])for(const boundary of ['strict','inclusive'])
    proposals.push({edit:{profit,boundary},method:'bounded-search'})
  for(const {edit,method} of proposals){
    signal.throwIfAborted()
    let corrected
    try{corrected=applyEdits(files,edit)}catch{continue}
    const artifact=await compileDispatch(corrected)
    if(artifact.digest!==pins.fixed)continue
    const result=await evaluate(artifact,'retry')
    if(result.passed===result.count)return {corrected,artifact,method,result}
  }
  throw Error('No supported repair')
}
