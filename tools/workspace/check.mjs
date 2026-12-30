import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import ts from 'typescript'
import {desk} from '../../developer/desk.mjs'
import {patch,run,build,validate} from './core.mjs'
import {loadProject,propose} from './project.mjs'
import {oracle} from './host.mjs'
import {submit} from './trial.mjs'
const base=fileURLToPath(new URL('../../projects/afterglow',import.meta.url))
const project=await loadProject(base)
test('reproduce the two builds from the published receipt',async()=>{
 const receipt=JSON.parse(await readFile(new URL('../../assets/afterglow-240.json',import.meta.url)))
 let files=project.files
 for(const [index,edit] of [project.change,receipt.fix].entries()){
  files=patch(files,edit)
  const result=await oracle({...project,files})
  assert.equal(result.source,receipt.attempts[index].source)
  assert.equal(result.digest,receipt.attempts[index].digest)
  assert.equal(result.values.filter((n,i)=>n===project.expected[i]).length,[5,12][index])
 }
 for(const [name,source] of Object.entries(files))assert.equal(source,(await readFile(join(base,'verified',name),'utf8')).replace(/\r\n/g,'\n'))
})
test('a new TypeScript module graph works without a project name switch',async()=>{
 const j={files:{'curve.ts':'export const square=(x:number)=>x*x','plot.ts':"import {square} from './curve'; export function solve(x:number,y:number){return square(x)+y}"},entry:'plot.ts',cases:[[3,1],[7,-1]]}
 const b=await build(ts,j)
 assert.deepEqual(await run(b.code,j.cases),[10,48])
 assert.throws(()=>validate({...j,files:{...j.files,'../oops.ts':'x'}}))
 assert.throws(()=>patch(j.files,{file:'plot.ts',line:1,before:'stale',after:'bad'}))
})
test('no ambient host I/O and only finite integers can cross the VM',async()=>{
 for(const expr of ['typeof fetch','typeof process','typeof document','typeof indexedDB','typeof require']){
   assert.deepEqual(await run('()=>Number(('+expr+')==="undefined")',[[]]),[1])
 }
 await assert.rejects(run('()=>({})',[[]]))
 await assert.rejects(run('()=>1.5',[[]]))
 await assert.rejects(run('()=>{while(true){}}',[[]]))
})
test('invalid model lines fail closed',async()=>{
 const model={list:[{id:'llama'}],prepare:()=>async()=>({text:JSON.stringify({expression:'1; return 2'})})}
 await assert.rejects(propose(model,project,project.files,[1],new AbortController().signal))
})
test('a device grant alone cannot start a workspace and revocation ends an in-flight request',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'shares-workspace-'))
 const device={id:'a'.repeat(16),label:'Lab',owner:'host',binding:'b'.repeat(64),fingerprint:createHash('sha256').update('c'.repeat(64)).digest('hex'),ai:true,auto:true,operators:false,labAccess:'browser-projects-v1'}
 await writeFile(join(dir,'browsers.json'),JSON.stringify([device]))
 const hub=await desk({dir,env:{SHARES_WORKSPACE:'1',SHARES_REPORT_DEVICE:device.id},identity:()=>device.binding,audit:{record:async()=>{}}})
 t.after(async()=>{hub.close();await wait(100);await rm(dir,{force:true,recursive:true,maxRetries:4})})
 const {ticket}=await hub.guest({action:'resume',automatic:true},'c'.repeat(64))
 const guest=data=>hub.guest(data,ticket)
 const status=async()=>(await guest({action:'status',workspace24:true})).workspace
 const permit=enable=>guest({action:'workspaceAccess',policy:'isolated-ts-v1',enable})
 assert.equal((await status()).allowed,false)
 await wait(900)
 await assert.rejects(submit(dir,base,'Lab'),/permission/)
 await permit(true);await wait(900)
 await assert.rejects(submit(dir,base,'Other'),/permission/)
 const done=assert.rejects(submit(dir,base,'Lab',()=>{}),/revoked/)
 for(let i=0;i<100&&!(await status()).job;i++)await wait(50)
 const {job}=await status()
 assert.ok(job)
 await assert.rejects(guest({action:'workspace',id:job.id,rev:3,op:'take'}))
 await permit(false);await done
 assert.equal((await status()).allowed,false)
 await assert.rejects(guest({action:'workspace',id:job.id,rev:0,op:'take'}))
})
