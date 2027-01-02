// Loopback only. Real portal assets and browser, synthetic session and faults.
import {portal} from '../../developer/desk.mjs'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
let mismatches=0,resumes=0,drop=false,busy=false,ready=false,loads=0,blocked=true,checks=0,starts=0
const web=await portal({guest:async req=>{
 if(req.action==='resume'){resumes++;return {ticket:'b'.repeat(64)}}
 if(req.action==='leave')return {}
 if(req.action!=='status'||drop){drop=false;throw Error('restart')}
 if(req.workspaceRunner==='ready')ready=true
 return {quick:true,remaining:200000,device:{registered:true,auto:true,label:'Test',owner:'Local'},
   workspace:{allowed:true,job:busy?{stage:'building',active:true,name:'Test'}:undefined}}
}},{SHARES_FRAME:'1',SHARES_WORKSPACE:'1'})
const browser=await chromium.launch()
try{
 const page=await browser.newPage()
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.addInitScript(()=>{
  if(window!==top)return
  localStorage.setItem('shares.browser.v1','a'.repeat(64))
  localStorage.setItem('shares.browser.v1.auto','1')

 })
 await page.route(web.url+'/',async route=>{
  const response=await route.fetch()
  if(route.request().isNavigationRequest()){
   if(++loads===1)return route.fulfill({response,body:(await response.text()).replace(/shares-ui" content="[a-f0-9]{64}/,'shares-ui" content="'+'0'.repeat(64))})
  }else checks++
  await route.fulfill({response})
 })
 await page.route(web.url+'/workspace-worker.js',async route=>{
  if(route.request().resourceType()==='fetch'&&blocked){
    mismatches++
    return route.fulfill({contentType:'text/javascript',body:'/* wrong release */'})
  }
  if(++starts===1)return route.fulfill({status:503,body:''})
  return route.continue()
 })
 const until=async fn=>{
  for(let i=0;i<180;i++){if(fn())return;await wait(125)}
  throw Error(JSON.stringify({resumes,loads,checks,starts,errors,ready}))
 }
 const online=async()=>page.evaluate(()=>dispatchEvent(new Event('online')))
 await page.goto(web.url)
 await until(()=>ready&&starts>=2)
 console.log('503 -> compiler ready')
 drop=true;ready=false
 await until(()=>resumes===2&&ready)
 assert.equal(loads,1)
 console.log('Session loss -> automatic resume')
 await page.evaluate(()=>{document.getElementById('product').value='unsaved'})
 await wait(31000)
 await online();await wait(350);assert.equal(checks,0)
 busy=true
 await page.waitForFunction(()=>document.getElementById('wsNote').textContent.includes('Test'))
 await page.evaluate(()=>{const el=document.getElementById('product');el.value=el.defaultValue})
 await online();await wait(350);assert.equal(checks,0)
 busy=false
 await page.waitForFunction(()=>!document.getElementById('wsNote').textContent.includes('Test'))
 await online();await until(()=>mismatches===1);await wait(500)
 assert.equal(loads,1)
 console.log('Draft, active work and wrong worker digest each deferred update')
 blocked=false;ready=false
 await online()
 await until(()=>loads===2&&resumes===3&&ready)
 assert.deepEqual(errors,[])
 console.log('Verified update -> one automatic reload -> ready')
}finally{await browser.close();web.close()}
