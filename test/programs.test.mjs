import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp,rm,copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { names, publicRows, sample, watchPrograms } from '../field/programs.mjs'
import { startCenter } from '../developer/center.mjs'
import { adminHeaders } from '../tools/session-fixture.mjs'

async function temp(t) {
  const dir=await mkdtemp(join(tmpdir(),'shares-watch-'))
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}))
  return dir
}

test('watch list limits, exact names, no paths or remote payload extensions',()=>{
  for (const name of ['bad','*.exe','A:foo.exe','../a.exe','x|foo.exe','cmd.exe /c run.exe','x".exe',123])
    assert.throws(()=>names([name]))
  assert.throws(()=>names(['App.exe','app.EXE']))
  assert.throws(()=>names(Array.from({length:9},(_,i)=>i+'.exe')))
  assert.equal(names(['POS 인쇄 (2).exe','a.b.exe']).length,2)
  const r={name:'POS.exe',count:1,mib:2,history:'01',checkedAt:123}
  assert.deepEqual(publicRows([{...r,secret:'never'}]),[r])
  for (const history of ['0','??','<html>','1'.repeat(31)])
    assert.deepEqual(publicRows([{...r,history}]),[])
})

test('checks survive restart as configuration only and failed queries stay unknown',async t=>{
  const file=join(await temp(t),'programs.json')
  let fail=false,n=1
  const probe=()=>{ if (fail) throw Error();return [{count:n,mib:n*10}] }
  const app=await watchPrograms(file,probe)
  const row={action:'add',name:'Test.exe'}
  await assert.rejects(app.change(row,()=>false))
  assert.deepEqual(app.snapshot(),[])
  await app.change(row,()=>true)
  await app.tick()
  n=0
  await app.tick()
  fail=true
  await app.tick()
  assert.match(app.snapshot()[0].history,/10\?$/)
  assert.equal(app.snapshot()[0].count,null)
  for (let i=0;i<35;i++) await app.tick()
  assert.equal(app.snapshot()[0].history.length,30)
  await app.close()
  const other=await watchPrograms(file,probe)
  await other.tick()
  assert.equal(other.snapshot()[0].history,'?')
  await other.change({...row,action:'remove'},()=>true)
  assert.deepEqual(other.snapshot(),[])
  await other.close()
})

test('center restricts watch changes to a local administrator',async t=>{
  const dir=await temp(t)
  const app=await startCenter(dir,{},[],0)
  try {
    const headers={...await adminHeaders(app),origin:app.url,'Content-Type':'application/json'}
    const post=(path,data,h=headers)=>fetch(app.url+path,{headers:h,method:'POST',body:JSON.stringify(data)})
    const view={name:'reader',password:randomUUID()}
    const add={name:'node.exe',action:'add'}
    assert.equal((await fetch(app.url+'/programs',{headers:{'X-ShareS':'dashboard'}})).status,401)
    assert.equal((await post('/users',{...view,action:'create',role:'viewer'})).status,200)
    const user=await (await post('/login',view)).json()
    const viewer={...headers,Authorization:'Bearer '+user.token}
    assert.equal((await post('/programs',add,viewer)).status,403)
    assert.equal((await fetch(app.url+'/catalog',{headers:viewer})).status,403)
    assert.equal((await fetch(app.url+'/catalog',{headers:{'X-ShareS':'dashboard'}})).status,401)
    if (process.platform==='win32') {
      const choices=await (await fetch(app.url+'/catalog',{headers})).json()
      assert.ok(choices.includes('node.exe') && choices.includes('svc:EventLog'))
      assert.ok(choices.every(n=>!n.includes('\\')))
    }
    assert.equal((await post('/programs',add,{...headers,origin:'http://invalid.local'})).status,403)
    if (process.platform==='win32') {
      assert.equal((await post('/programs',add)).status,200)
      assert.equal((await post('/programs',add)).status,400)
      const result=await (await fetch(app.url+'/programs',{headers:viewer})).json()
      assert.equal(result.editable,false)
      assert.equal(result.rows[0].name,'node.exe')
      assert.equal((await post('/programs',{...add,action:'remove'})).status,200)
      const audit=await (await fetch(app.url+'/audit',{headers})).json()
      assert.ok(audit.some(r=>r.action==='watch' && r.result==='ok'))
    } else assert.equal((await post('/programs',add)).status,403)
  } finally {await app.close()}
})

test('Windows reports an isolated executable starting and exiting',{skip:process.platform!=='win32'},async t=>{
  const name='ShareS-'+randomUUID().slice(0,10)+'.exe'
  const file=join(await temp(t),name)
  await copyFile(process.execPath,file)
  const child=spawn(file,['-e','setTimeout(()=>{},20000)'],{windowsHide:true})
  const closed=once(child,'close')
  try {
    await once(child,'spawn')
    const [live,absent]=await sample([name,'NoTest-'+name])
    assert.equal(live.count,1)
    assert.ok(live.mib>0)
    assert.equal(absent.count,0)
  } finally {child.kill();await closed}
  assert.equal((await sample([name]))[0].count,0)
})
