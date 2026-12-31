import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import decode,{init} from '@jsquash/webp/decode.js'
const check=x=>{if(!x)throw Error('Invalid workspace canvas')}
let ready
export function previewBytes(url){
 check(typeof url==='string'&&url.length<=22000&&/^data:image\/webp;base64,[a-zA-Z0-9+/]+=*$/.test(url))
 const b=Buffer.from(url.slice(23),'base64')
 // A single bounded opaque VP8 frame from the sample renderer.
 check(b.length>=30&&b.toString('latin1',0,4)==='RIFF'&&b.readUInt32LE(4)===b.length-8&&b.toString('latin1',8,12)==='WEBP')
 let at=12
 if(b.toString('latin1',at,at+4)==='VP8X'){
   check(b.readUInt32LE(16)===10&&b[20]===32&&b.readUIntLE(24,3)===415&&b.readUIntLE(27,3)===519)
   check(b.toString('latin1',30,34)==='ICCP')
   const size=b.readUInt32LE(34)
   at=38+size+(size&1)
 }
 check(at+18<=b.length&&b.toString('latin1',at,at+4)==='VP8 ')
 const len=b.readUInt32LE(at+4)
 check(at+8+len+(len&1)===b.length&&b.readUInt16LE(at+14)===416&&b.readUInt16LE(at+16)===520)
 return b
}
export function validateRegions(regions){
 check(Array.isArray(regions)&&regions.length>=1&&regions.length<=16)
 for(const {label,box,color,tolerance,min,max} of regions){
   check(typeof label==='string'&&/^[a-zA-Z0-9 -]{1,48}$/.test(label))
   check(Array.isArray(box)&&box.length===4&&box.every(Number.isSafeInteger))
   const [x,y,w,h]=box
   check(x>=0&&y>=0&&w>0&&h>0&&x+w<=416&&y+h<=520)
   check(Array.isArray(color)&&color.length===3&&color.every(v=>Number.isInteger(v)&&v>=0&&v<=255))
   check(Number.isInteger(tolerance)&&tolerance>=0&&tolerance<=90&&Number.isInteger(min)&&Number.isInteger(max)&&min>=0&&min<=max&&max<=w*h)
 }
}
export function inspectPixels(frame,regions){
 validateRegions(regions)
 check(frame?.width===416&&frame.height===520&&frame.data?.length===416*520*4)
 const {data}=frame
 const observations=regions.map(({label,box:[x,y,w,h],color:[r,g,b],tolerance:t,min,max})=>{
   let count=0
   for(let row=y;row<y+h;row++)for(let col=x;col<x+w;col++){
     const i=(row*416+col)*4
     if(Math.abs(data[i]-r)<=t&&Math.abs(data[i+1]-g)<=t&&Math.abs(data[i+2]-b)<=t&&data[i+3]===255)count++
   }
   return {label,count,min,max,passed:count>=min&&count<=max}
 })
 return {observations,passed:observations.every(o=>o.passed)}
}
export async function analyze(url,regions){
 const b=previewBytes(url)
 ready??=readFile(new URL('./codec/dec/webp_dec.wasm',import.meta.resolve('@jsquash/webp/decode.js')))
    .then(bytes=>WebAssembly.compile(bytes)).then(mod=>init(mod))
 await ready
 const image=await decode(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))
 return {...inspectPixels(image,regions),sha256:createHash('sha256').update(b).digest('hex')}
}
