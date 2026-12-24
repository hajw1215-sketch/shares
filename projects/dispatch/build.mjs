import {mkdir,writeFile} from 'node:fs/promises'
import {sources,compileDispatch,repairDispatch} from '../../developer/dispatch-build.mjs'
import {evaluate} from '../../docs/dispatch-worker.js'

const dir=new URL('./dist/',import.meta.url)
await mkdir(dir,{recursive:true})
const files=await sources()
const first=await compileDispatch(files)
const failures=await evaluate(first,'first')
const fix=await repairDispatch(files,failures,null,new AbortController().signal)
const stress=await evaluate(fix.artifact,'stress')
for(const [name,data] of Object.entries({'first.wasm':Buffer.from(first.bytes,'base64'),
  'dispatch.wasm':Buffer.from(fix.artifact.bytes,'base64'),'policy.ts':fix.corrected['policy.ts'],
  'results.json':JSON.stringify({first:failures,retry:fix.result,stress},null,2)})){
  await writeFile(new URL(name,dir),data)
}
for(const r of [failures,fix.result,stress])console.log(r.passed+'/'+r.count,r.trace)
if(stress.passed!==stress.count||failures.passed===failures.count)process.exitCode=1
