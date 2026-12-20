// Offline smoke test of the exact runtime and payload extracted by Setup.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sandbox, serve } from '../developer/dashboard.mjs'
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
