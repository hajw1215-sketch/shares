// Disposable integration fixture. Never opens a real registration or desktop.
import {desk,portal} from '../../developer/desk.mjs'
import {reportTool} from '../../developer/report-agent.mjs'
import {createRequire} from 'node:module'
import {mkdtemp,readFile,writeFile,rm,mkdir} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const {chromium}=createRequire(new URL('../../tools/workspace/package.json',import.meta.url))('playwright-core')
const out=process.argv[2]
assert.ok(out,'Pass a fresh output directory')
await mkdir(out)
const dir=await mkdtemp(join(tmpdir(),'moru-'))
let hub,web,browser,ctx,engine
try{
 const env={SHARES_CAFE:'1'}
 const open=()=>desk({dir,env,engine:engine||{list:[{id:'llama'}]},identity:()=>'f'.repeat(64),audit:{record:async()=>{}}})
 hub=await open()
 const {pin,ticket}=await hub.guest({action:'new'})
 const {id}=await hub.controller({action:'link',pin,label:'Local test',save:true,ai:true},{name:'tester',role:'admin',mfa:true},async()=>true)
 const {credential}=await hub.guest({action:'accept',save:true,ai:true,automatic:true,labPolicy:'browser-projects-v1'},ticket)
 hub.close()
 env.SHARES_REPORT_DEVICE=id
 if(process.env.SHARES_QWEN_GGUF){
  const {createEngine}=await import('../../tools/qwen/engine.mjs')
  engine=await createEngine(process.env.SHARES_QWEN_GGUF,{compact:true})
  const ask=engine.prepare
  engine.prepare=args=>async signal=>{
    const result=await ask(args)(signal)
    if(args.input.startsWith('Repair TypeScript.'))console.log('Local expression received')
    return result
  }
 }
 hub=await open()
 web=await portal(hub,env)
 browser=await chromium.launch({args:['--disable-gpu']})
 const size={width:1280,height:800}
 ctx=await browser.newContext({viewport:size,recordVideo:{dir:out,size}})
 const page=await ctx.newPage()
 page.on('pageerror',e=>console.error(e.message))
 page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,130))})
 for(const path of ['monitor.html','monitor.js']){
  const body=await readFile(new URL(path,import.meta.url))
  await page.route(web.url+'/'+path,route=>route.fulfill({body,contentType:path.endsWith('html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}))
 }
 await page.goto(web.url+'/monitor.html')
 await page.evaluate(credential=>monitor(credential),credential)
 const request=await reportTool(dir,'cafe',{})
 let job,prior
 for(let i=0;i<450;i++){
  await wait(250)
  const row=await reportTool(dir,'cafe_status',{})
  if(row.job?.id!==request.id)continue
  job=row.job
  const key=job.stage+' '+job.results.at(-1)?.screens.length
  if(prior!==key){console.log(key,job.method??'',job.reason??'');prior=key}
  if(!job.active)break
 }
 assert.ok(job)
 const {events,results,method,stage,priorApproval}=job
 const receipt={environment:'Local Chromium / loopback',priorApproval,stage,method,results,
   events:events.map(([name,time])=>[name,time-events[0][1]])}
 await writeFile(join(out,'receipt.json'),JSON.stringify(receipt,null,2)+'\n')
 assert.equal(stage,'verified')
 assert.deepEqual(results.map(r=>r.passed),[32,36])
 assert.equal(priorApproval,true)
 if(engine)assert.equal(method,'local-source')
 const app=page.frameLocator('#cafeFrame')
 await app.locator('#add-latte').waitFor({timeout:10000})
 await wait(1300)
 for(const k of ['add-latte','plus-latte','add-bread','coupon']){
   await app.locator('#'+k).click({timeout:4500});await wait(720)
 }
 assert.equal(await app.locator('#total').innerText(),'₩11,000')
 await page.screenshot({path:join(out,'basket.png')})
 await wait(1000)
 await app.locator('#pay').click()
 await app.locator('#receipt').waitFor({timeout:4500})
 assert.match(await app.locator('#paid').innerText(),/11,000/)
 await wait(2400)
 await app.locator('#next').click()
 assert.equal(await app.locator('#count').innerText(),'0')
 await wait(800)
 await ctx.close();ctx=null
 console.log('Receipt and reset verified.')
}finally{
 await ctx?.close();await browser?.close();web?.close();hub?.close()
 await engine?.release()
 await rm(dir,{recursive:true,force:true,maxRetries:5})
}
