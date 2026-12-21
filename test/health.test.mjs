import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,rm,writeFile,readFile,access } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile,spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { destinations } from '../developer/incidents.mjs'
import { programAlerts } from '../developer/program-alerts.mjs'
import { watchPrograms,publicRows,sample } from '../field/programs.mjs'
import { uptime } from '../field/uptime.mjs'
import { recovery,launch } from '../field/restart.mjs'
import { createHash } from 'node:crypto'

async function temp(t) {
  const dir=await mkdtemp(join(tmpdir(),'shares-health-'))
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:10}))
  return dir
}
test('hung, unknown and headless checks retain only safe fields and stable 24h counters',async t=>{
  const file=join(await temp(t),'programs.json')
  await writeFile(file,'{"programs":["Test.exe"]}')
  let row={count:1,mib:10,window:true,hung:true,match:true,path:'local'}
  const watcher=await watchPrograms(file,()=>[row])
  await watcher.tick()
  const [first]=publicRows(watcher.snapshot())
  assert.equal(first.history,'h')
  assert.ok(first.hung && first.window)
  assert.equal(first.path,undefined)
  assert.equal(first.match,undefined)
  row=null
  await watcher.tick()
  row={count:1,mib:2}
  await watcher.tick()
  assert.deepEqual(watcher.snapshot()[0].stats,{up:1,down:1,unknown:1})
  await watcher.close()
  const reopened=await watchPrograms(file,()=>[row])
  await reopened.tick()
  assert.deepEqual(reopened.snapshot()[0].stats,{up:2,down:1,unknown:1})
  await reopened.close()
  const book=await uptime(file+'.other',[])
  book.add('app','0',0)
  book.add('app','?',60000)
  assert.deepEqual(book.add('app','1',86400000),{up:1,down:0,unknown:1})
})

test('only a matched previous process can restart, never hung, unknown, replaced or looping',async()=>{
  let starts=0
  const step=recovery(async(r,enabled)=>{if (!await enabled()) throw Error();starts++})
  const rule={path:'local',sha256:'abc'}
  const run=(r,time=0,allow=true)=>step('A.exe',rule,r,time,()=>allow)
  const ok={count:1,match:true},down={count:0}
  await run(down)
  await run(down)
  await run({count:1,match:false})
  await run(down)
  await run(down)
  await run({...ok,hung:true})
  await run({...ok,hung:true})
  await run(down)
  await run(null)
  await run(down)
  assert.equal(starts,0)
  assert.equal(await run(down),'launched')
  await run(down)
  await run(ok)
  await run(down)
  assert.equal(await run(down),'held')
  await run(down,700000)
  assert.equal(starts,1)
  await run(ok,700000)
  await run(down,710000)
  assert.equal(await run(down,720000,false),'held')
  assert.equal(starts,1)
  assert.equal(await step('A.exe',undefined,ok,900000),'off')
})

test('Telegram and Discord receive only opted-in program transitions, never secrets or paths',async()=>{
  const requests=[]
  const env={SHARES_TELEGRAM_TOKEN:'12345:'+'a'.repeat(30),SHARES_TELEGRAM_CHAT:'12345',
    SHARES_DISCORD_WEBHOOK:'https://discord.com/api/webhooks/123456/'+'x'.repeat(24),
    SHARES_ALERT_URL:'https://invalid.example/test'}
  const transport=async(url,opt)=>{
    const telegram=String(url).includes('telegram.org')
    requests.push(JSON.parse(opt.body))
    return {ok:true,json:async()=>telegram?{ok:true,result:{message_id:1}}:{id:'123'}}
  }
  assert.equal(destinations(env,transport).program,undefined)
  const alerts=programAlerts('desk',destinations({...env,SHARES_PROGRAM_ALERTS:'1'},transport))
  const issue={name:'Desk.exe',count:1,hung:true,path:'private-path'}
  for (const row of [issue,issue,{...issue,count:null},issue,{...issue,count:0,hung:false},{...issue,hung:false}]) alerts.sample([row])
  await alerts.drain()
  assert.equal(requests.length,6)
  assert.match(requests[0].text,/Desk.exe · Not responding/)
  assert.match(requests[2].text,/Stopped/)
  assert.match(requests[5].content,/Recovered/)
  assert.deepEqual(requests[5].allowed_mentions,{parse:[]})
  assert.doesNotMatch(JSON.stringify(requests),/private-path|aaaaaa|xxxxxx/)
  assert.equal(alerts.view([issue])[0].delivery,'sent')
  const failed=programAlerts('desk',destinations({...env,SHARES_PROGRAM_ALERTS:'1'},async()=>{throw Error()}))
  failed.sample([issue])
  await failed.drain()
  assert.deepEqual(failed.view([issue])[0].channels,{telegram:'failed',discord:'failed'})
})

test('Windows GUI probe and exact-file relaunch use an isolated fixture',{skip:process.platform!=='win32',timeout:60000},async t=>{
  const dir=await temp(t)
  const name='Watch'+randomUUID().slice(0,8)+'.exe',path=join(dir,name)
  const source=join(dir,'window.cs')
  await writeFile(source,`using System;using System.Windows.Forms;using System.IO;
class WindowTest {
 [STAThread] static void Main(){
  var f=new Form{Text="ShareS test",Opacity=0};
  var timer=new Timer{Interval=100};
  var end=DateTime.UtcNow.AddSeconds(40);
  timer.Tick+=delegate{
    if(File.Exists("exit") || DateTime.UtcNow>end){f.Close();return;}
    if(File.Exists("freeze")){
      File.WriteAllText("frozen","1");
      while(File.Exists("freeze") && !File.Exists("exit") && DateTime.UtcNow<end) System.Threading.Thread.Sleep(100);
    }
  };
  f.Shown+=delegate{File.WriteAllText("ready","1");timer.Start();};
  Application.Run(f);
 }
}`)
  await promisify(execFile)(join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),
    ['/nologo','/target:winexe','/reference:System.Windows.Forms.dll','/out:'+path,source],{windowsHide:true})
  const until=async fn=>{
    for(let i=0;i<70;i++){if(await fn()) return;await wait(100)}
    assert.fail('Fixture did not reach requested state')
  }
  const exists=n=>access(join(dir,n)).then(()=>true,()=>false)
  const child=spawn(path,[],{cwd:dir,stdio:'ignore'})
  const rule={path,sha256:createHash('sha256').update(await readFile(path)).digest('hex')}
  try {
    await until(()=>exists('ready'))
    const inspect=async()=> (await sample([name],[rule]))[0]
    const live=await inspect()
    assert.ok(live.match && live.window && !live.hung)
    await writeFile(join(dir,'freeze'),'')
    await until(()=>exists('frozen'))
    assert.equal((await inspect()).hung,true)
    await writeFile(join(dir,'exit'),'')
    await until(()=>child.exitCode!==null)
    for (const f of ['ready','exit','freeze']) await rm(join(dir,f))
    assert.equal((await inspect()).count,0)
    await assert.rejects(launch({...rule,sha256:'0'.repeat(64)},()=>true))
    await assert.rejects(launch(rule,()=>false))
    const step=recovery()
    await step(name,rule,live,0)
    await step(name,rule,{count:0},10000)
    assert.equal(await step(name,rule,{count:0},20000,async()=>(await inspect()).count===0),'launched')
    await until(()=>exists('ready'))
    const after=await inspect()
    assert.equal(after.count,1)
    assert.ok(after.window && after.match && !after.hung)
  } finally {
    await writeFile(join(dir,'exit'),'')
    await until(async()=> (await sample([name]))[0].count===0)
  }
})
