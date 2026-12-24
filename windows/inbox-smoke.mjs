import {desk,portal} from '../developer/desk.mjs'
import {mkdtemp,rm,copyFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'

const dir=await mkdtemp(join(tmpdir(),'shares-inbox-'))
const root=fileURLToPath(new URL('.',import.meta.url))
const probe=join(dir,'test.exe')
const local=process.argv.includes('--model')
const env={SHARES_GUEST_AI_ONLY:'1',SHARES_AI_MODEL:'Qwen2.5-1.5B-Instruct',SHARES_AI_PORT:'18717'}
const hub=await desk({dir,env,identity:()=> 'b'.repeat(64),audit:{record:async()=>{}},
  ...(local?{}:{engine:{list:[{id:'llama'}],prepare:()=>async()=>({text:'Evening coffee'})}})})
const app=await portal(hub)
const admin=(action,data={})=>hub.controller({action,...data},{name:'host',role:'admin',mfa:true},async()=>true)
const children=[]
function launch(){
  const sub=spawn(probe,[app.url,dir],{windowsHide:true,stdio:['pipe','pipe','inherit']})
  children.push(sub)
  sub.completion=once(sub,'exit').then(([code])=>assert.equal(code,0))
  sub.completion.catch(()=>{})
  return sub
}
async function read(sub){
  return Promise.race([once(sub.stdout,'data').then(([line])=>line.toString().trim()),sub.completion.then(()=>{throw Error('Unexpected exit')})])
}
try{
  execFileSync(join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),[
    '/nologo','/utf8output','/target:exe','/platform:x64','/codepage:65001','/reference:System.Net.Http.dll',
    '/reference:System.Web.Extensions.dll','/reference:Microsoft.CSharp.dll','/reference:System.Security.dll',
    '/out:'+probe,'InboxClient.cs','InboxArt.cs','Shortcuts.cs','InboxProbe.cs'],{cwd:root,stdio:'inherit'})
  const first=launch()
  const {id}=await admin('link',{pin:await read(first),label:'QA Inbox',save:true,ai:true})
  await first.completion
  const sub=launch()
  let grant
  for(let i=0;i<80&&!grant;i++){await wait(150);grant=(await admin('list')).devices[0].grant}
  assert.ok(grant,'native resume')
  const delivered=read(sub)
  await admin('dispatch',{id,grant,mode:'poster'})
  assert.equal(await delivered,'rendered')
  assert.ok((await admin('list')).jobs[0].shown)
  if(process.argv[3])await copyFile(join(dir,'sample.png'),resolve(process.argv[3]))
  sub.stdin.end('ok\n')
  await sub.completion
  assert.equal((await admin('list')).devices.length,0)
  console.log('PASS: Windows shortcut in test folder, DPAPI, process restart, automatic resume, stream, PNG, receipt, removal')
}finally{
  for(const sub of children)if(sub.exitCode===null)sub.kill()
  app.close();hub.close()
  await rm(dir,{recursive:true,force:true,maxRetries:4})
}
