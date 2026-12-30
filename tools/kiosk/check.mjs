import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm,cp} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {load,compile,repair} from './build.mjs'
import {price} from './price.mjs'
import {release} from './release.mjs'
import {patch} from '../workspace/core.mjs'
const read=name=>readFile(new URL(name,import.meta.url),'utf8')
test('price module and offline cache match the deployed bundle',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'ciao-check-'))
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}))
 await cp(new URL('../../docs/ciao/',import.meta.url),dir,{recursive:true})
 const {source,checks}=await price()
 assert.equal(checks,1836)
 assert.equal(source,(await read('../../docs/ciao/price.js')).replace(/\r\n/g,'\n'))
 await release(dir)
 assert.equal(await readFile(join(dir,'offline.js'),'utf8'),(await read('../../docs/ciao/offline.js')).replace(/\r\n/g,'\n'))
})
test('reproduce both layout trials, digests and kiosk pixel measurements',async()=>{
 const p=await load()
 const worker=await read('../../docs/frame-worker.js')
 const trials=JSON.parse(await read('../../assets/kiosk-250.json'))
 assert.equal(trials.length,2)
 for(const job of trials){
   assert.equal(job.stage,'verified')
   assert.deepEqual(job.results.map(r=>r.passed),[3,16])
   for(const [index,files] of [p.files,patch(p.files,job.edit)].entries()){
     const build=await compile(p,files)
     const {digest,source,values}=job.results[index]
     assert.equal(build.source,source)
     assert.equal(build.digest,digest)
     assert.ok(worker.includes(digest))
     assert.deepEqual(build.expected,values)
     const binary=new WebAssembly.Module(Buffer.from(build.bytes,'base64'))
     assert.deepEqual(WebAssembly.Module.imports(binary),[])
     assert.deepEqual(WebAssembly.Module.exports(binary),[{name:'content',kind:'function'}])
   }
 }
})
test('unapproved output never reaches the kiosk',async()=>{
 const project=await load(),build=await compile(project,project.files)
 const engine={list:[{id:'llama'}],prepare:()=>async()=>({text:'{"expression":"canvas + padding"}'})}
 await assert.rejects(repair(engine,project,project.files,build.expected,new AbortController().signal))
})
