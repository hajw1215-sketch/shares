import {createHash} from 'node:crypto'
import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {price} from './price.mjs'
const hash=b=>createHash('sha256').update(b).digest('hex')
const root=fileURLToPath(new URL('../../docs/ciao/',import.meta.url))
export async function release(dir=root){
 const manifest={}
 const expected=await price()
 for(const name of ['index.html','price.js','shop.js','shop.css','flavors.png','scoop.svg','manifest.webmanifest']){
   const file=join(dir,name)
   if(name!=='flavors.png'){
     const text=(await readFile(file,'utf8')).replace(/\r\n/g,'\n')
     if(name==='price.js' && text!==expected.source)throw Error('Pricing kernel mismatch')
     await writeFile(file,text)
   }
   manifest[name]=hash(await readFile(file))
 }
 const template=(await readFile(new URL('worker.txt',import.meta.url),'utf8')).replace(/\r\n/g,'\n')
 const id=hash(JSON.stringify(manifest)+template).slice(0,24)
 await writeFile(join(dir,'offline.js'),template.replace('__ASSETS__',JSON.stringify(manifest)).replace('__ID__',JSON.stringify(id)))
 return id
}
if(process.argv[1]&&import.meta.filename===resolve(process.argv[1]))console.log(await release(process.argv[2]))
