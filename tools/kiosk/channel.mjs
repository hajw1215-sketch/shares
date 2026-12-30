// Single-kiosk pilot. Bind only to loopback, front with the site's HTTPS endpoint.
// Only the staged, OS-verified Ciao package can enter the feed. No raw executable route.
import {createServer} from 'node:http'
import {timingSafeEqual,createHash,randomUUID} from 'node:crypto'
import {readFile,writeFile,mkdir,rename,stat,unlink} from 'node:fs/promises'
import {join,resolve,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {checkoutBuild,runPrices,reference,sales} from '../../developer/checkout-build.mjs'
import {diagnose,build,validateReport} from './native-cycle.mjs'
import assert from 'node:assert/strict'

const invoke=promisify(execFile)
const json=async file=>JSON.parse(await readFile(file,'utf8'))
const hash=data=>createHash('sha256').update(data).digest('hex')
const save=async(path,data)=>{
 const tmp=path+'.'+randomUUID()
 await writeFile(tmp,data,{flag:'wx',mode:0o600})
 await rename(tmp,path)
}
const ok=sales.map(reference)
const prefix='/ciao-win/'
// Serve only the fixed Ciao descriptor. Never publish arbitrary XML from the handoff folder.
export function descriptor(origin,publisher,version){
 assert.match(version,/^2\.6\.[1-9]\d{0,3}\.0$/)
 assert.match(publisher,/^CN=[^\x00-\x1f]+$/)
 const escaped=publisher.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const url=origin+prefix
 return `<?xml version="1.0" encoding="utf-8"?>
<AppInstaller xmlns="http://schemas.microsoft.com/appx/appinstaller/2018" Version="${version}" Uri="${url}Ciao.appinstaller">
  <MainPackage Name="ShareS.CiaoKiosk" Publisher="${escaped}" Version="${version}" ProcessorArchitecture="x64" Uri="${url}Ciao-${version}.msix"/>
  <UpdateSettings><OnLaunch HoursBetweenUpdateChecks="0" ShowPrompt="false" UpdateBlocksActivation="false"/></UpdateSettings>
</AppInstaller>`
}
export async function verifyCandidate(dir,signed,origin,publisher,packageHash){
 const meta=await json(join(dir,'build.json'))
 assert.match(meta.version,/^2\.6\.[1-9]\d{0,3}\.0$/)
 assert.equal(meta.variant,'fixed')
 assert.equal(meta.kernel,'45ba4d7608d6aeb2d45196db301c0faa3655e135406b80ca7f3a592dd33bc071')
 const result=await json(join(dir,'check','native-check.json'))
 assert.equal(validateReport(meta,result,ok),8)
 const name='Ciao-'+meta.version+'.msix'
 assert.match(packageHash,/^[a-f0-9]{64}$/)
 assert.equal(hash(await readFile(join(dir,name))),packageHash)
 const xml=descriptor(origin,publisher,meta.version)
 const bytes=await readFile(signed)
 assert.ok(bytes.length>0&&bytes.length<16000000)
 const path=join(dir,'verified-'+randomUUID()+'.msix')
 await writeFile(path,bytes,{flag:'wx'})
 try{await invoke('python',[fileURLToPath(new URL('verify-return.py',import.meta.url)),join(dir,name),path,publisher,meta.version,meta.exe],{windowsHide:true,timeout:40000})}finally{await unlink(path)}
 return {meta,name,xml,bytes}
}
export function serveFile(req,res,release){
 const name=req.url.slice(prefix.length)
 const index=name==='Ciao.appinstaller'
 if(!release||(!index&&name!==release.name))return res.writeHead(404).end()
 const data=index?Buffer.from(release.xml):release.bytes
 const h={'Cache-Control':'no-store','Content-Type':index?'application/appinstaller':'application/msix',
    'Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'}
 let start=0,end=data.length-1,code=200
 if(req.headers.range){
   const parts=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range)
   if(parts){start=Number(parts[1]);end=parts[2]?Math.min(Number(parts[2]),end):end}
   if(!parts||start>end||start>=data.length)return res.writeHead(416,{'Content-Range':'bytes */'+data.length}).end()
   code=206;h['Content-Range']='bytes '+start+'-'+end+'/'+data.length
 }
 res.writeHead(code,{...h,'Content-Length':end-start+1})
 res.end(req.method==='HEAD'?undefined:data.subarray(start,end+1))
}
export function listener(token,getRelease,health){
 assert.match(token,/^[a-f0-9]{64}$/)
 return createServer(async(req,res)=>{
   try{
     if(!req.url.startsWith(prefix))return res.writeHead(404).end()
     if(['GET','HEAD'].includes(req.method))return serveFile(req,res,getRelease())
     if(req.method!=='POST'||req.url!==prefix+'health')return res.writeHead(404).end()
     const header=req.headers.authorization||''
     if(!/^Bearer [a-f0-9]{64}$/.test(header)||!timingSafeEqual(Buffer.from(header.slice(7)),Buffer.from(token)))
        return res.writeHead(403).end()
     if(!/^application\/json(;|$)/i.test(req.headers['content-type']||''))return res.writeHead(415).end()
     let text=''
     for await(const chunk of req){text+=chunk;if(text.length>512)throw Error()}
     const status=await health(JSON.parse(text))
     res.writeHead(status,{'Cache-Control':'no-store'}).end()
   }catch{if(!res.headersSent)res.writeHead(409);res.end()}
 })
}
// Local opt-in for an already authorized publisher. Only the just-built fixed
// package from queue() is eligible. Nothing in the HTTP body selects a key or file.
export async function checkPublisher(publisher,thumbprint,timestamp){
 assert.match(thumbprint,/^[a-fA-F0-9]{40}$/)
 const tsa=new URL(timestamp)
 assert.ok(tsa.protocol==='https:'&&!tsa.username&&!tsa.password&&!tsa.hash)
 assert.ok(process.platform==='win32')
 const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const script=fileURLToPath(new URL('check-publisher.ps1',import.meta.url))
 const env={...process.env,CIAO_PUBLISHER:publisher,CIAO_SIGNER_THUMBPRINT:thumbprint}
 delete env.CIAO_RECEIPT_TOKEN
 const {stdout}=await invoke(shell,['-NoProfile','-NonInteractive','-File',script],{env,windowsHide:true,timeout:45000})
 const tool=stdout.trim()
 assert.ok(isAbsolute(tool)&&tool.toLowerCase().endsWith('\\signtool.exe'))
 return tool
}
async function signRepair(root,bytes,fixed,publisher,signer){
 assert.equal(fixed.exit,0)
 assert.equal(fixed.passed,8)
 assert.equal(fixed.kernel,'45ba4d7608d6aeb2d45196db301c0faa3655e135406b80ca7f3a592dd33bc071')
 assert.equal(hash(bytes),fixed.packageHash)
 const {thumbprint,timestamp}=signer
 const tool=await checkPublisher(publisher,thumbprint,timestamp)
 const path=join(root,'repair-'+randomUUID()+'.msix')
 await writeFile(path,bytes,{flag:'wx',mode:0o600})
 try{
   const env={...process.env}
   delete env.CIAO_RECEIPT_TOKEN
   await invoke(tool,['sign','/s','My','/sha1',thumbprint,'/fd','SHA256','/tr',timestamp,'/td','SHA256',path],
                {env,windowsHide:true,timeout:90000})
   await writeFile(join(root,'signed.msix'),await readFile(path),{flag:'wx',mode:0o600})
 }finally{await unlink(path)}
}
export async function controller(cfg){
 const {origin,publisher,model,sdk}=cfg
 const root=resolve(cfg.root)
 assert.match(origin,/^https:\/\/[a-z0-9.-]+$/)
 assert.ok(!origin.endsWith('.invalid')&&publisher.startsWith('CN='))
 await mkdir(root,{recursive:true})
 const stateFile=join(root,'channel.json'),log=async()=>save(stateFile,JSON.stringify(state))
 let state={stage:'waiting'},release=null,busy=false
 try{state=await json(stateFile)}catch(e){if(e.code!=='ENOENT')throw e}
 if(state.stage==='diagnosing'){state.stage='held';state.reason='interrupted';await log()}
 const initial=await checkoutBuild('first')
 // The only accepted failing build comes from a local manifest. A client cannot specify a version to build.
 const installed=cfg.installed?await json(cfg.installed):null
 if(installed){
   assert.equal(installed.kernel,initial.digest)
   assert.match(installed.version,/^2\.6\.[1-9]\d{0,3}\.0$/)
 }
 if(state.candidate)assert.match(state.candidate,/^[0-9a-f-]{36}$/)
 const candidate=()=>join(root,state.candidate,'fixed')
 // Bootstrap a clean channel only from the local passing acceptance record.
 if(cfg.initial && state.stage==='waiting'){
   assert.ok(!installed)
   const proof=await json(join(cfg.initial,'acceptance.json'))
   const fixed=proof.windowsHost[1]
   assert.ok(fixed.exit===0&&fixed.passed===8&&proof.summary.method==='local-model')
   const dir=join(cfg.initial,'fixed'),meta=await json(join(dir,'build.json'))
   assert.equal(meta.variant,'fixed')
   assert.equal(meta.exe,fixed.exe)
   assert.equal(meta.version,fixed.version)
   assert.match(meta.version,/^2\.6\.[1-9]\d{0,3}\.0$/)
   const name='Ciao-'+meta.version+'.msix'
   const bytes=await readFile(join(dir,name))
   assert.equal(hash(bytes),fixed.packageHash)
   const xml=await readFile(join(dir,'Ciao.appinstaller'),'utf8')
   assert.ok(xml.includes('Uri="'+origin+prefix+'Ciao.appinstaller"'))
   state={candidate:randomUUID(),stage:'awaiting-signature',expected:meta.exe,packageHash:fixed.packageHash}
   await mkdir(join(candidate(),'check'),{recursive:true})
   await save(join(candidate(),name),bytes)
   await save(join(candidate(),'build.json'),JSON.stringify(meta))
   await save(join(candidate(),'check','native-check.json'),await readFile(join(dir,'check','native-check.json')))
   await save(join(candidate(),'Ciao.appinstaller'),xml)
   await log()
   await save(join(root,'sign-request.msix'),bytes)
 }
 async function queue(observation){
   const revision=Number(installed.version.split('.')[2])+1
   assert.ok(revision<=9999)
   state={stage:'diagnosing',candidate:randomUUID(),source:installed.exe}
   await log()
   const run=join(root,state.candidate)
   await mkdir(run)
   const engine=await (await import('../qwen/engine.mjs')).createEngine(model)
   const {artifact,summary}=await diagnose(initial,observation,engine)
   state.diagnosis=summary
   const fixed=await build({root:run,sdk,publisher,origin},artifact,'fixed','2.6.'+revision+'.0')
   const name='Ciao-'+fixed.version+'.msix'
   state.stage='awaiting-signature';state.expected=fixed.exe;state.packageHash=fixed.packageHash
   await log()
   const bytes=await readFile(join(candidate(),name))
   assert.equal(hash(bytes),state.packageHash)
   if(cfg.signer){
     try{await signRepair(root,bytes,fixed,publisher,cfg.signer)}
     catch{state.reason='signing-failed';await log();throw Error('Signing failed')}
   }else await save(join(root,'sign-request.msix'),bytes)
 }
 let rejected=null
 async function promote(){
   if(busy||!['awaiting-signature','published','confirmed'].includes(state.stage)||release)return
   busy=true
   try{
     const signed=join(root,'signed.msix')
     let file
     try{file=await stat(signed)}catch(e){if(e.code==='ENOENT')return;throw e}
     if(file.size>16000000||!file.isFile())return
     const fingerprint=file.mtimeMs+':'+file.size
     if(fingerprint===rejected)return
     let active
     try{active=await verifyCandidate(candidate(),signed,origin,publisher,state.packageHash)}
     catch(e){rejected=fingerprint;throw e}
     assert.equal(active.meta.exe,state.expected)
     release=active
     if(state.stage==='awaiting-signature')state.stage='published'
     await log()
   }finally{busy=false}
 }
 const status=async row=>{
   if(busy)return 503
   if(release&&row.exe===release.meta.exe){
     validateReport(release.meta,row,ok)
     state.stage='confirmed';state.confirmed=Date.now()
     await log()
     return 204
   }
   if(!installed)return 409
   validateReport(installed,row,runPrices(initial))
   if(state.stage==='waiting'){
     busy=true
     void queue(row).catch(async error=>{state.stage='held';state.reason??=String(error.code||'check-failed');await log()}).finally(()=>{busy=false})
   }
   return 204
 }
 return {status,promote,get:()=>release}
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 const [root,sdk,model,installed]=process.argv.slice(2)
 if(!root||!sdk||!model)throw Error('Expected CHANNEL_FOLDER WEBVIEW_NUPKG GGUF [INSTALLED_BUILD_JSON]')
 const {CIAO_ORIGIN:origin,CIAO_PUBLISHER:publisher,CIAO_RECEIPT_TOKEN:token}=process.env
 const {CIAO_SIGNER_THUMBPRINT:thumbprint,CIAO_TIMESTAMP_URL:timestamp}=process.env
 const signer=thumbprint||timestamp?{thumbprint,timestamp}:null
 if(signer){
   assert.ok(installed&&!process.env.CIAO_INITIAL_BUILD,'Local signing only applies to a repair of a known installed build')
   await checkPublisher(publisher,thumbprint,timestamp)
 }
 const service=await controller({root:resolve(root),origin,publisher,model,sdk,installed,signer,initial:process.env.CIAO_INITIAL_BUILD})
 const server=listener(token,service.get,service.status)
 server.listen(8786,'127.0.0.1')
 setInterval(()=>service.promote().catch(()=>console.error('Signed candidate held for review')),10000)
}
