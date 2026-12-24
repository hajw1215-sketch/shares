// Windows-only integration test. Exercise the real window with a test-only startup/profile root.
import {desk,portal} from '../developer/desk.mjs'
import {mkdtemp,rm,copyFile,readFile,writeFile,mkdir,access} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
const dir=await mkdtemp(join(tmpdir(),'shares-inbox-window-'))
const root=fileURLToPath(new URL('.',import.meta.url))
const local=process.argv.includes('--model')
const env={SHARES_GUEST_AI_ONLY:'1',SHARES_AI_MODEL:'Qwen2.5-1.5B-Instruct',SHARES_AI_PORT:'18717'}
const open=()=>desk({dir,env,identity:()=> 'b'.repeat(64),audit:{record:async()=>{}},
  ...(local?{}:{engine:{list:[{id:'llama'}],prepare:()=>async()=>({text:'Evening coffee'})}})})
let hub=await open(),app=await portal(hub)
const admin=(action,data={})=>hub.controller({action,...data},{name:'host',role:'admin',mfa:true},async()=>true)
const profile=join(dir,'ShareS','Inbox')
const children=[]
function launch(exe,args){
  const p=spawn(join(dir,exe),args,{windowsHide:true,stdio:['pipe','pipe','inherit']})
  p.done=once(p,'exit').then(([code])=>assert.equal(code,0))
  p.done.catch(()=>{})
  children.push(p)
  return p
}
function compile(exe,args){
  execFileSync(join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),[
    '/nologo','/utf8output','/target:exe','/platform:x64','/codepage:65001','/reference:System.Net.Http.dll',
    '/reference:System.Web.Extensions.dll','/reference:Microsoft.CSharp.dll','/reference:System.Security.dll',
    '/out:'+join(dir,exe),'InboxClient.cs','InboxArt.cs','Shortcuts.cs',...args],{cwd:root,stdio:'inherit'})
}
async function until(label,fn){
  for(let i=0;i<190;i++){
    const result=await fn()
    if(result)return result
    if(children.at(-1).exitCode!=null)throw Error('Unexpected exit during '+label)
    await wait(200)
  }
  throw Error('Timeout during '+label)
}
try{
  const src=(await readFile(join(root,'Inbox.cs'),'utf8'))
    .replace(/Environment\.GetFolderPath\(Environment\.SpecialFolder\.(LocalApplicationData|Startup)\)/g,'Fixture')
    .replace('Local\\ShareS-Inbox-190','Local\\ShareS-Test-'+process.pid)
    .replace('Application.Run(form);','form.ShowInTaskbar=false;form.Opacity=0;Application.Run(form);')
  assert.ok(!src.includes('GetFolderPath')&&src.match(/Path.combine\(Fixture/ig)?.length===3)
  await writeFile(join(dir,'Inbox.cs'),src)
  const upgrade=process.argv.includes('--upgrade')
  if(!upgrade)compile('pair.exe',['InboxProbe.cs'])
  compile('window.exe',['/main:WindowTest',join(dir,'Inbox.cs'),'InboxWindowProbe.cs','ReportAgent.cs'])
  await mkdir(profile,{recursive:true})
  let id
  if(upgrade){
    const receiver=resolve(process.argv[process.argv.indexOf('--upgrade')+1])
    compile('upgrade.exe',['InboxSetup.cs','InboxInstallProbe.cs','/resource:'+receiver+',receiver'])
    const {pin,ticket}=await hub.guest({action:'new'})
    id=(await admin('link',{pin,label:'QA Inbox',save:true,ai:true})).id
    const {credential}=await hub.guest({action:'accept',save:true,ai:true,automatic:true},ticket)
    app.close();hub.close()
    Object.assign(env,{SHARES_INBOX_FORMAT:'setup',SHARES_INBOX_DEVICE:id,SHARES_INBOX_PACKAGE:receiver,
      SHARES_INBOX_SHA256:createHash('sha256').update(await readFile(receiver)).digest('hex')})
    hub=await open();app=await portal(hub)
    const web=(await hub.guest({action:'resume',automatic:true},credential)).ticket
    const {ref}=await hub.guest({action:'downloadInbox'},web)
    const old=process.argv.indexOf('--previous')
    const setup=launch('upgrade.exe',[app.url,'ShareS-Inbox-Setup-'+ref+'.exe',...(old>0?[resolve(process.argv[old+1])]:[])])
    const mark=await Promise.race([once(setup.stdout,'data').then(([v])=>v.toString().trim()),setup.done.then(()=>{throw Error('no setup request')})])
    const pending=(await hub.guest({action:'status'},web)).desktop.setup
    assert.ok(pending.startup&&pending.tag===mark)
    await hub.guest({action:'setupDecision',approve:true,ref,tag:mark},web)
    await setup.done
    await hub.guest({action:'leave'},web)
    assert.deepEqual(await readFile(join(profile,'ShareS-Inbox.exe')),await readFile(receiver))
    assert.equal((await admin('list')).devices.length,1)
    console.log('PASS: existing browser approval, isolated Windows install, one device, browser disconnected')
  }else{
    const first=launch('pair.exe',[app.url,profile])
    const pin=await Promise.race([once(first.stdout,'data').then(([v])=>v.toString().trim()),first.done.then(()=>{throw Error('no code')})])
    id=(await admin('link',{pin,label:'QA Inbox',save:true,ai:true})).id
    await first.done
  }
  const window=launch('window.exe',[])
  const grant=()=>until('auto-connect',async()=>(await admin('list')).devices[0]?.grant)
  async function send(mode){
    const job=await admin('dispatch',{id,grant:await grant(),mode,input:'Write a short welcome for the Moonlight cafe.',lang:'en'})
    await until(mode+' receipt',async()=>(await admin('list')).jobs.some(j=>j.id===job.id&&j.shown))
    await until(mode+' display',()=>access(join(dir,mode+'.png')).then(()=>true,()=>false))
    console.log('PASS: '+mode+' in Inbox window and display receipt')
  }
  await send('draft')
  await admin('revoke',{id})
  await wait(3800)
  assert.equal((await admin('list')).devices[0].online,false)
  await admin('reconnect',{id})
  await send('poster')
  await writeFile(join(dir,'stop'),'')
  await window.done
  await admin('remove',{id})
  if(process.argv[3]&&!process.argv[3].startsWith('--')){
    for(const mode of ['draft','poster'])await copyFile(join(dir,mode+'.png'),resolve(process.argv[3],mode+'.png'))
  }
  console.log('PASS: sign-in path, automatic reconnection, pause and resume in an isolated profile')
}finally{
  for(const sub of children)if(sub.exitCode===null)sub.kill()
  app.close();hub.close()
  await rm(dir,{recursive:true,force:true,maxRetries:4})
}
