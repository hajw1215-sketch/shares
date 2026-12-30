// Host-only Windows acceptance run. All tools and destinations are selected locally.
// An observed mismatch stops the run. Never sign the regression package.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {checkoutBuild,repair,runPrices,sales,reference} from '../../developer/checkout-build.mjs'
import {price} from './price.mjs'

const invoke=promisify(execFile)
const here=fileURLToPath(new URL('./',import.meta.url))
const sha=b=>createHash('sha256').update(b).digest('hex')
const json=async(file)=>JSON.parse(await readFile(file,'utf8'))
const save=(file,value)=>writeFile(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'})
export function validateReport(meta,report,expected){
 assert.deepEqual(Object.keys(report).sort(),['exe','values','version'])
 assert.match(report.exe,/^[a-f0-9]{64}$/)
 assert.equal(meta.exe,report.exe)
 assert.equal(meta.version,report.version)
 assert.deepEqual(report.values,expected)
 return report.values.filter((v,i)=>v===reference(sales[i])).length
}
export async function verifyBuild(dir,artifact,regression){
 const binary=join(dir,'app','Ciao.exe'),meta=await json(join(dir,'build.json'))
 assert.equal(meta.exe,sha(await readFile(binary)))
 assert.equal(meta.kernel,artifact.digest)
 const checkdir=join(dir,'check')
 await mkdir(checkdir)
 let exit=0
 try{await invoke(binary,['--self-test'],{cwd:checkdir,timeout:45000,windowsHide:true})}
 catch(e){if(e.code!==11||!regression)throw e;exit=e.code}
 assert.equal(exit,regression?11:0)
 const report=await json(join(checkdir,'native-check.json'))
 const passed=validateReport(meta,report,runPrices(artifact))
 assert.equal(passed,regression?2:8)
 const msix=join(dir,'Ciao-'+meta.version+'.msix')
 return {...report,passed,kernel:meta.kernel,packageHash:sha(await readFile(msix)),exit}
}
export async function build(config,artifact,variant,version){
 const {root,sdk,publisher,origin}=config
 assert.ok(['regression','fixed'].includes(variant))
 const dest=join(root,variant)
 await writeFile(join(root,variant+'.wasm'),Buffer.from(artifact.bytes,'base64'),{flag:'wx'})
 await invoke('python',[join(here,'native.py'),sdk,dest,version,variant,publisher,origin],
  {timeout:60000,windowsHide:true})
 return verifyBuild(dest,artifact,variant==='regression')
}
export async function diagnose(initial,observation,engine){
 const result=await repair(initial,observation.values,engine,new AbortController().signal)
 assert.equal(result.method,'local-model','No valid model response. Automatic native release held.')
 assert.deepEqual(result.edit,{op:'sub',floor:true})
 const {checks,source}=await price()
 assert.ok(source.includes(result.artifact.bytes))
 return {artifact:result.artifact,summary:{method:result.method,model:engine.list[0].model,change:result.edit,tests:result.checks,priceTests:checks}}
}
export async function run(config,model,remote){
 await mkdir(config.root)
 const initial=await checkoutBuild('first')
 const first=await build(config,initial,'regression','2.6.1.0')
 console.log('Original Windows check',first.passed,'of 8')
 if(remote){
   assert.equal(remote.stage,'verified')
   assert.equal(remote.repair.method,'local-model')
   assert.equal(remote.results[0].digest,first.kernel)
   assert.deepEqual(remote.results[0].values,first.values)
 }
 const engine=await (await import('../qwen/engine.mjs')).createEngine(model)
 const {artifact,summary}=await diagnose(initial,first,engine)
 console.log('Local model',summary)
 const second=await build(config,artifact,'fixed','2.6.2.0')
 assert.notEqual(first.exe,second.exe)
 if(remote){
   assert.equal(remote.results[1].digest,second.kernel)
   assert.deepEqual(remote.results[1].values,second.values)
 }
 const proof={windowsHost:[first,second],summary,pairedBrowserMatched:!!remote,msixInstalled:false}
 await save(join(config.root,'acceptance.json'),proof)
 console.log('Rebuilt Windows check',second.passed,'of 8. Browser matched:',!!remote)
 return proof
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
 const [root,sdk,model,receipt]=process.argv.slice(2)
 if(!model)throw Error('Expected NEW_DIRECTORY SDK_NUPKG GGUF [BROWSER_RECEIPT]')
 const publisher=process.env.CIAO_PUBLISHER||'CN=ShareS Community (self-signed)'
 const origin=process.env.CIAO_ORIGIN||'https://kiosk.example.invalid'
 await run({root:resolve(root),sdk:resolve(sdk),origin,publisher},resolve(model),receipt?await json(receipt):null)
}
