// Local integration harness. No access to a registered device or real inbox.
import {createServer} from 'node:http'
import {chromium} from 'playwright-core'
import {readFile} from 'node:fs/promises'
import {worker} from './bundle.mjs'
import {runFlow} from './flow.mjs'
import {oracle} from './host.mjs'
import {hash} from './core.mjs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const out=process.argv[2]
assert.ok(out,'Specify a new output directory')
const server=createServer()
const b=await chromium.launch({headless:true})
let starts=0,compiler=0
try{
 const page=await b.newPage()
 const scripts={'/workspace-worker.js':await worker(),'/cafe-typescript.js':await readFile('node_modules/typescript/lib/typescript.js'),
  '/workspace.js':await readFile('docs/workspace.js'),'/react-lab.js':await readFile('docs/react-lab.js')}
 const html=await readFile('docs/join.html','utf8')
 const panel=html.slice(html.indexOf('<section id="wsCard"'),html.indexOf('<section id="labCard"'))
 server.on('request',(req,res)=>{
  const key=req.url
  if(key==='/'){
   res.setHeader('Content-Type','text/html')
   return res.end('<meta charset="utf-8">'+panel+'<script src="/react-lab.js"></script><script src="/workspace.js"></script>')
  }
  if(!Object.hasOwn(scripts,key)){res.writeHead(404);return res.end()}
  if(key==='/workspace-worker.js'&&++starts===1){res.writeHead(503);return res.end()}
  if(key==='/cafe-typescript.js')compiler++
  res.setHeader('Content-Type','text/javascript')
  if(key.includes('worker'))res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'")
  res.end(scripts[key])
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 await page.goto('http://127.0.0.1:'+server.address().port+'/')
 await page.evaluate(()=>{
  const $=id=>document.getElementById(id)
  window.rx=workspacePanel({$,show:(id,on)=>$(id).hidden=!on,t:x=>x,api:(action,m)=>window.exchange(m)})
  window.refresh=setInterval(()=>rx.update({allowed:true,job:window.job}),150)
 })
 await page.waitForFunction(()=>rx.runner==='ready',null,{timeout:35000})
 assert.equal(starts,2)
 const send=async(_,spec)=>{
  const ref=await oracle(spec)
  const {source,digest,interaction,preview}=await page.evaluate(({spec,base})=>new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Browser test timed out')),32000)
   let source
   window.exchange=async m=>{
    if(m.op==='take')return {view:'lab',base,...spec,...spec.repair}
    if(m.op==='saved')source=m.source
    if(m.op==='cancel')reject(Error(m.reason))
    if(m.op==='result'){
     clearTimeout(timer)
     window.job=null
     resolve({source,...m})
    }
    return {ok:true}
   }
   window.job={id:crypto.randomUUID(),rev:0,active:true,name:'Flow',stage:'offered'}
   rx.update({allowed:true,job:window.job})
  }),{spec,base:await hash(spec.files)})
  assert.equal(source,ref.source)
  assert.equal(ref.digest,digest)
  assert.deepEqual(ref.states,interaction.states)
  const bytes=Buffer.from(preview.split(',')[1],'base64')
  return {row:{source,digest,interaction,canvas:createHash('sha256').update(bytes).digest('hex')},bytes}
 }
 await runFlow({project:'projects/zest/broken',good:'projects/zest',device:'local-chromium',out,
  buttons:process.argv.includes('--buttons'),send,drill:true})
 await page.evaluate(()=>{clearInterval(window.refresh);rx.update({allowed:false})})
 assert.equal(await page.evaluate(()=>rx.runner),'waiting')
 assert.equal(starts,2)
 assert.equal(compiler,1)
 console.log('Local browser only. One 503, one automatic retry, one compiler load, permission revoked.')
}finally{server.close();await b.close()}
