import {execFileSync,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {desk,portal} from '../developer/desk.mjs'
import {reportTool} from '../developer/report-agent.mjs'
const dir=await mkdtemp(join(tmpdir(),'shares-report-'))
const exe=join(dir,'report.exe')
let hub,app
try{
  execFileSync(join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),[
    '/nologo','/utf8output','/target:exe','/platform:x64','/codepage:65001','/reference:System.Net.Http.dll',
    '/reference:System.Web.Extensions.dll','/reference:Microsoft.CSharp.dll','/reference:System.Security.dll',
    '/out:'+exe,'/main:ReportProbe','InboxClient.cs','InboxArt.cs','Shortcuts.cs','Inbox.cs','ReportAgent.cs','ReportProbe.cs'
  ],{cwd:fileURLToPath(new URL('.',import.meta.url)),stdio:'inherit'})
  const device={label:'QA',owner:'host',id:'a'.repeat(16),binding:'b'.repeat(64),ai:true,auto:true,operators:false,
    fingerprint:'f'.repeat(64),inboxKey:createHash('sha256').update('c'.repeat(64)).digest('hex')}
  await writeFile(join(dir,'browsers.json'),JSON.stringify([device]))
  hub=await desk({dir,env:{SHARES_REPORT_DEVICE:device.id},audit:{record:async()=>{}},identity:()=>device.binding})
  app=await portal(hub)
  const {id}=await reportTool(dir,'request',{mode:'product',source:'local'})
  await promisify(execFile)(exe,[app.url],{cwd:dir,windowsHide:true,timeout:20000})
  const {job}=await reportTool(dir,'status')
  assert.equal(job.id,id)
  assert.equal(job.state,'saved')
  assert.match(await readFile(join(dir,'output.txt'),'utf8'),/TOTAL    42000 KRW/)
  console.log('PASS Windows client, local CSV, report, existing-file rejection and receipt')
}finally{
  app?.close();hub?.close()
  await rm(dir,{recursive:true,force:true,maxRetries:4})
}
