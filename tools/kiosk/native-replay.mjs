// Replay a real Windows regression receipt locally, without installing, signing or publishing anything.
import {controller,listener} from './channel.mjs'
import {readFile,mkdir,copyFile} from 'node:fs/promises'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const [root,run,sdk,model]=process.argv.slice(2)
if(!model)throw Error('Expected NEW_DIRECTORY ACCEPTANCE_DIRECTORY WEBVIEW_NUPKG GGUF')
await mkdir(root)
const token=randomBytes(32).toString('hex')
const config={root,origin:'https://test.example.org',publisher:'CN=Ciao Local QA',sdk,model,
 installed:join(run,'regression','build.json')}
const agent=await controller(config)
const server=listener(token,agent.get,agent.status)
server.listen(0,'127.0.0.1')
await once(server,'listening')
try{
 const target='http://127.0.0.1:'+server.address().port+'/ciao-win/'
 const report=JSON.parse(await readFile(join(run,'regression','check','native-check.json'),'utf8'))
 const post=async (obj,auth=token)=> (await fetch(target+'health',{method:'POST',body:JSON.stringify(obj),
    headers:{'content-type':'application/json',authorization:'Bearer '+auth}})).status
 assert.equal(await post(report,'x'.repeat(64)),403)
 assert.equal(await post({...report,version:'2.9.0.0'}),409)
 assert.equal(await post({...report,values:[999]}),409)
 assert.equal(await post(report),204)
 console.log('Report authenticated. Invalid version and wrong samples rejected.')
 for(let i=0;i<240;i++){
   await delay(500)
   const state=JSON.parse(await readFile(join(root,'channel.json'),'utf8'))
   if(state.stage==='held')throw Error('Repair held')
   if(state.stage==='awaiting-signature'){
      console.log(state.stage,state.diagnosis)
      await copyFile(join(root,'sign-request.msix'),join(root,'signed.msix'))
      await assert.rejects(agent.promote(),e=>e.cmd?.includes('verify-return.py')&&e.code===31)
      assert.equal(agent.get(),null)
      assert.equal((await fetch(target+'Ciao.appinstaller')).status,404)
      console.log('Windows rejected unsigned candidate. Feed empty.')
      break
   }
   if(i===239)throw Error('Timeout')
 }
}finally{server.close()}
