import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {runInNewContext} from 'node:vm'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtemp,rm,readFile,writeFile,stat,mkdir} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {desk} from '../developer/desk.mjs'
import {createReportAgent,reportTool} from '../developer/report-agent.mjs'

async function fixture(t){
  const home=await mkdtemp(join(tmpdir(),'shares-report-'))
  t.after(()=>rm(home,{recursive:true,force:true,maxRetries:3}))
  const dir=join(home,'.shares','center')
  await mkdir(dir,{recursive:true})
  return {home,dir}
}
const audit={record:async()=>{}}
const sample={mode:'daily',source:'sample'}
const hash=x=>createHash('sha256').update(x).digest('hex')
test('MCP to a scoped browser, local write and receipt',async t=>{
  const {home,dir}=await fixture(t)
  const seed=(id,key)=>({id:id.repeat(16),binding:'b'.repeat(64),owner:'host',label:'QA '+id,
    ai:true,operators:false,auto:true,fingerprint:hash(key.repeat(64))})
  const device=seed('a','c')
  await writeFile(join(dir,'browsers.json'),JSON.stringify([device,seed('d','e')]))
  const hub=await desk({dir,env:{SHARES_REPORT_DEVICE:device.id,SHARES_GUEST_AI_ONLY:'1'},
    identity:()=>device.binding,audit,engine:{list:[]}})
  t.after(()=>hub.close())
  function mcp(name,args={}){
    const lines=[{method:'initialize',id:0},{method:'notifications/initialized'},
      {id:1,method:'tools/call',params:{name,arguments:args}}]
    const raw=execFileSync(process.execPath,[fileURLToPath(new URL('../developer/codex-mcp.mjs',import.meta.url))],
      {env:{...process.env,HOME:home,USERPROFILE:home},input:lines.map(m=>JSON.stringify({...m,jsonrpc:'2.0'})).join('\n')+'\n',encoding:'utf8'})
    return JSON.parse(raw.trim().split('\n')[1]).result
  }
  assert.equal(JSON.parse(mcp('shares_status').content[0].text).device,device.label)
  assert.equal(mcp('shares_request',{...sample,path:'x'}).isError,true)
  const {id}=JSON.parse(mcp('shares_request',sample).content[0].text)
  async function connect(key){
    const {ticket}=await hub.guest({action:'resume',automatic:true},key.repeat(64))
    const api=(action,params)=>hub.guest({action,...params},ticket)
    const before=await api('status')
    assert.equal(before.reportStatus,key==='c'?'disabled':undefined)
    assert.equal(before.report,undefined)
    await api('display',{enable:true})
    return api
  }
  const api=await connect('c'),other=await connect('e')
  for(let n=0;n<30&&!(await api('status')).report;n++)await wait(80)
  const state=await api('status')
  assert.equal(state.reportStatus,'offered')
  const job=state.report
  assert.equal(job.id,id)
  assert.equal((await other('status')).report,undefined)
  const approve={id,decision:'approve'}
  await assert.rejects(other('reportDecision',approve))
  await assert.rejects(api('reportDecision',{...approve,path:'file'}))
  await assert.rejects(api('reportDecision',{id,decision:'saved'}))
  const dest=join(home,'report.txt')
  const nodes={},$=id=>nodes[id]??={}
  const window={async showSaveFilePicker(){
    await writeFile(dest,'',{flag:'wx'})
    return {name:'report.txt',getFile:async()=>({size:(await stat(dest)).size,text:()=>readFile(dest,'utf8')}),
      createWritable:async()=>({write:s=>writeFile(dest,s),close:async()=>{}})}
  }}
  const src=await readFile(new URL('../docs/report.js',import.meta.url),'utf8')
  const Agent=runInNewContext(src+'\nreportAgent',{window,TextEncoder,TextDecoder})
  const agent=Agent({$,api,t:s=>s,show:()=>{}})
  agent.update(job,device)
  await assert.rejects(stat(dest))
  await $('reportSave').onclick()
  assert.match(await readFile(dest,'utf8'),/20500 KRW\r\n2026-12-02    21500 KRW\r\n\r\nTOTAL    42000 KRW\r\nROWS    4/)
  const result=mcp('shares_status').content[0].text
  assert.equal(JSON.parse(result).job.state,'saved')
  assert.equal(JSON.parse(result).receiving,true)
  assert.equal((await api('status')).reportStatus,'saved')
  assert.doesNotMatch(result,/42000|report\.txt/)
  await assert.rejects(api('reportDecision',approve))
  agent.update({...job,id:'second',source:'local',mode:'product'},device)
  const file=$('reportCSV')
  for(const item of ['=evil','Latte']){
    file.files=[{name:'example.csv',size:55,arrayBuffer:async()=>new TextEncoder().encode('date,item,quantity,unit_price\n2026-01-01,'+item+',2,300')}]
    await file.onchange()
    assert.equal($('reportSave').disabled,item!=='Latte')
  }
  assert.match($('reportPreview').textContent,/Latte    600 KRW/)
})
test('request lifecycle, expiry, withdraw, revocation and lost session',async t=>{
  const {dir}=await fixture(t)
  let target={},time=Date.now()
  const server=await createReportAgent({dir,device:{label:'QA'},audit,eligible:()=>target,now:()=>time})
  t.after(()=>server.close())
  const call=(action,args)=>reportTool(dir,action,args)
  const tick=async()=>{await server.tick();return (await call('status')).job.state}
  await assert.rejects(call('request',{...sample,mode:'shell'}))
  const {id}=await call('request',sample)
  assert.equal(await tick(),'waiting')
  await assert.rejects(call('request',sample))
  await call('cancel',{id})
  assert.equal(await tick(),'cancelled')
  target={room:{}}
  const next=await call('request',sample)
  assert.equal(await tick(),'offered')
  await server.handle(target.room,{id:next.id,decision:'approve'})
  target={room:{}}
  assert.equal(await tick(),'unconfirmed')
  await call('request',sample)
  await tick()
  target=null
  assert.equal(await tick(),'revoked')
  target={room:{}}
  await call('request',sample)
  await tick()
  time+=900001
  assert.equal(await tick(),'expired')
})
