import {checkoutBuild,patch,runPrices,sales,reference} from '../../developer/checkout-build.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
export async function price(receipt){
 const initial=await checkoutBuild('first')
 const build=await patch(initial.source,{op:'sub',floor:true})
 assert.equal(build.digest,'45ba4d7608d6aeb2d45196db301c0faa3655e135406b80ca7f3a592dd33bc071')
 if(receipt){
   const remote=JSON.parse(await readFile(receipt,'utf8'))
   assert.equal(remote.digest,build.digest)
   assert.equal(remote.corrected,build.source)
 }
 assert.deepEqual(runPrices(build),sales.map(reference))
 const cases=[]
 for(let i=0;i<=50;i++)for(const unit of [4500,5000,5500,6000,6500,7500,8000,8500,9000])for(const rebate of [0,1000,2000,50000])cases.push([i,unit,rebate])
 assert.deepEqual(runPrices(build,cases),cases.map(reference))
 return {source:"// Compiled on the host. SHA-256 "+build.digest+"\nconst quote = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob('"+build.bytes+"'), c=>c.charCodeAt(0)))).exports.quote\n",checks:cases.length}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 const out=await price(process.argv[2])
 await writeFile(new URL('../../docs/ciao/price.js',import.meta.url),out.source)
 console.log('Passed',out.checks,'price checks')
}
