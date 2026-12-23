import { trayStop } from '../shared/tray.mjs'
// Offline smoke test of the exact runtime and payload extracted by Setup.
import { invitationQR } from '../developer/qr.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sandbox, serve } from '../developer/dashboard.mjs'
assert.ok(invitationQR({id:'abcd1234',code:'1234567890abcdef'}).createDataURL(6).startsWith('data:image/gif;base64,'))
if (process.argv[2]==='--tray') {
  const dir=await mkdtemp(join(tmpdir(),'shares-tray-'))
  const instance=await startCenter(dir,{},[],0)
  const timeout=setTimeout(()=>process.exit(1),10000)
  trayStop(async()=>{
    await instance.close()
    await rmdir(dir)
    clearTimeout(timeout)
    process.exit(0)
  })
  console.log('ShareS management server',instance.url)
  await new Promise(()=>{})
}
const app = await serve([await sandbox()])
try {
  const headers = {'X-ShareS':'dashboard',origin:app.url,'Content-Type':'application/json'}
  const response = await fetch(app.url+'/login',{method:'POST',headers,
    body:JSON.stringify({name:'setup',password:randomUUID(),code:app.setup})})
  assert.equal(response.status,200)
  headers.Authorization = 'Bearer '+(await response.json()).token
  const [row] = await (await fetch(app.url+'/fleet',{headers})).json()
  assert.equal(row.price,'12.50')
  assert.equal(row.state,'online')
} finally { await app.close() }

// Also start an empty registry and serve all scripts without needing a pair.
import { startCenter } from '../developer/center.mjs'
import { mkdtemp,rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const directory = await mkdtemp(join(tmpdir(),'shares-center-'))
const center = await startCenter(directory,{},[],0)
try {
  assert.ok(center.setup)
  assert.match(await (await fetch(center.url)).text(),/data-mode="center"/)
  for (const name of ['center','qr-reader','programs','plans','operations','quality','screens','poster','paint','examples','desk']) assert.equal((await fetch(center.url+'/'+name+'.js')).status,200)
} finally {
  await center.close()
  await rmdir(directory)
}

// Test only the packaged loopback approval page. No peer, capture or permission prompt.
import { openScreen } from '../field/screen.mjs'
const approval=await openScreen({SHARES_BIND_ADDRESS:'100.70.1.42',SHARES_CENTER_ADDRESS:'100.70.2.8'})
try {
  assert.match(await (await fetch(approval.url)).text(),/id="permit"/)
  assert.match(await (await fetch(new URL('/share.js',approval.url))).text(),/getDisplayMedia/)
  assert.equal(approval.ready(),false)
} finally { approval.close() }

import { sample } from '../field/programs.mjs'
if (process.platform==='win32') {
  const [running,missing]=await sample(['node.exe','ShareS-'+randomUUID()+'.exe'])
  assert.ok(running.count>0)
  assert.equal(missing.count,0)
}
