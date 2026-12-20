import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

export async function adminHeaders(app) {
  const response = await fetch(app.url+'/login',{method:'POST',headers:{
    'X-ShareS':'dashboard',origin:app.url,'Content-Type':'application/json'
  },body:JSON.stringify({name:'admin',code:app.setup,password:randomUUID()})})
  assert.equal(response.status,200)
  return {'X-ShareS':'dashboard',Authorization:'Bearer '+(await response.json()).token}
}
