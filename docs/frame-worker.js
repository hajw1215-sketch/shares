'use strict'
// Two reviewed render kernels, no imports. The host compiles both from project source.
const hashes={first:'54e1903e4a39156c29f375c2aaaa92647cfc19d6d81234ca75eecb643ee600cb',
 retry:'55f29726b6455aeb1a360135494b46a5c397096fe0f62abb4c0be3a15c201b37'}
self.onmessage=async({data:{stage,artifact}})=>{
 try{
   const {bytes,digest,cases}=artifact
   if(bytes.length>128||!Object.hasOwn(hashes,stage)||digest!==hashes[stage]||cases.length!==16)throw Error()
   const raw=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))
   const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('')
   if(sha!==digest)throw Error()
   const mod=await WebAssembly.compile(raw)
   if(WebAssembly.Module.imports(mod).length||WebAssembly.Module.exports(mod).length!==1)throw Error()
   const {content}=new WebAssembly.Instance(mod).exports
   const target=new OffscreenCanvas(1,1),ctx=target.getContext('2d',{willReadFrequently:true})
   const values=cases.map(([canvas,padding,x,y])=>{
     if(![canvas,padding,x,y].every(Number.isInteger)||canvas<320||canvas>3840||padding<0||padding>200||x<1||y<1)throw Error()
     const w=content(canvas,padding),h=Math.floor(w*y/x)
     if(h<1||h+2*padding>4096||w<1)throw Error()
     target.width=canvas;target.height=h+2*padding
     ctx.fillStyle='#49dec9';ctx.fillRect(padding,padding,w,h)
     const row=ctx.getImageData(0,padding,canvas,1).data
     let observed=0
     for(let i=3;i<row.length;i+=4)if(row[i])observed++
     return [observed,target.height]
   })
   self.postMessage(values)
 }catch{self.postMessage(null)}
}
