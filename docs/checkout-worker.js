'use strict'
// One disposable worker, one pinned pricing module, eight public fixtures.
// No imports, filesystem, user data, network requests or dynamic JS.
const pins={
  first:'b93cb513811b4c0d402d41bc34d5bbdcfbc624ed16e8c787c3e34b55db04eda5',
  retry:'45ba4d7608d6aeb2d45196db301c0faa3655e135406b80ca7f3a592dd33bc071',
  baseline:'f2b22a743aaf75cf47068b93c2bd2e203c3177af3f623c7878a65850d2af6980'
}
self.onmessage=async({data})=>{
  try{
    const {stage,bytes,digest}=data
    if(!Object.hasOwn(pins,stage)||pins[stage]!==digest||typeof bytes!=='string'||bytes.length>128)throw Error()
    const raw=Uint8Array.from(atob(bytes),s=>s.charCodeAt(0))
    const sum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('')
    if(sum!==digest)throw Error()
    const module=await WebAssembly.compile(raw)
    if(WebAssembly.Module.imports(module).length||WebAssembly.Module.exports(module).length!==1)throw Error()
    const {quote}=new WebAssembly.Instance(module).exports
    const tests=[[3,500,250],[1,700,900],[2,450,0],[0,650,125],[1,360,360],[5,120,5],[0,0,0],[12,499,60]]
    self.postMessage(tests.map(inputs=>quote(...inputs)))
  }catch{self.postMessage(null)}
}
