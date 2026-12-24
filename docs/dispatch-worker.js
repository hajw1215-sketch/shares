// One pinned, import-free AssemblyScript project. Only deterministic fixtures.
export const pins={
  first:'0365964dfdd7d85a8bd605f39752eb3e1afa6aa5cfd91ba0f2b0e9f4384d05d0',
  fixed:'e84d49ddc9d14285dd1ee745f897e0c37e4bd9594dcda84f2ca286faecfbb977'
}
export const counts={first:96,retry:96,stress:4096}
const fixtures=[
  [0,[[0,15,80,15]]],
  [5,[[25,40,60,0],[0,20,100,0]]],
  [0,[[0,20,75,100]]],
  [0,[[0,15,105,30],[0,10,90,10],[10,20,75,5]]],
  [3,[]],
  [1,[[1,5,80,10],[5,8,75,10],[8,12,20,5]]]
]
export function schedule(index,stress=false){
  if(!stress&&index<fixtures.length)return fixtures[index]
  let seed=((index+1)^(stress?0x7234a91b:0x2ca5f17d))>>>0
  function rand(n){
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5
    return (seed>>>0)%n
  }
  const gap=rand(6)
  const routes=Array.from({length:stress?12:2+rand(9)},()=>{
    const start=rand(35)*5
    return [start,start+5*(1+rand(9)),rand(220)+10,rand(100)]
  })
  return [gap,routes]
}
// Independent exhaustive subset search. It does not use the planner's sort or recurrence.
export function oracle([gap,orders]){
  let best=0
  outer:for(let mask=1;mask<1<<orders.length;mask++){
    let value=0
    for(let i=0;i<orders.length;i++){
      if(!(mask&(1<<i)))continue
      const [start,end,fee,cost]=orders[i]
      for(let j=0;j<i;j++)if(mask&(1<<j)){
        const other=orders[j]
        if(start<other[1]+gap&&other[0]<end+gap)continue outer
      }
      value+=fee-cost
    }
    if(value>best)best=value
  }
  return best
}
async function hash(raw){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('')
}
export async function evaluate({bytes,digest},stage){
  if(!Object.hasOwn(counts,stage)||typeof bytes!=='string'||bytes.length>4096||
     digest!==(stage==='first'?pins.first:pins.fixed))throw Error('Build not approved')
  const raw=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))
  if(await hash(raw)!==digest)throw Error('Invalid build')
  const module=await WebAssembly.compile(raw)
  if(WebAssembly.Module.imports(module).length)throw Error('Imports refused')
  const {reset,offer,optimize}=new WebAssembly.Instance(module).exports
  const count=counts[stage],trace=[],failed=[]
  let passed=0,subsets=0
  for(let i=0;i<count;i++){
    const task=schedule(i,stage==='stress')
    reset()
    for(const order of task[1])if(!offer(...order))throw Error('Invalid fixture')
    const value=optimize(task[0]),expected=oracle(task)
    trace.push([i,value,expected])
    subsets+=1<<task[1].length
    if(value===expected)passed++
    else if(failed.length<4)failed.push([i,value,expected])
  }
  return {count,passed,subsets,trace:await hash(new TextEncoder().encode(JSON.stringify(trace))),failed}
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
  self.onmessage=async({data})=>{
    try{self.postMessage(await evaluate(data.artifact,data.stage))}
    catch{self.postMessage(null)}
  }
}
