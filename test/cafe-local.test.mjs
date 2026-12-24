import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'

test('standalone Moru shop accepts local orders, isolates tabs and rejects cross-origin submissions',{timeout:15000},async t=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('../projects/cafe/serve.mjs',import.meta.url))],{windowsHide:true})
  t.after(()=>{child.kill()})
  const address=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Moru exited')})])
  const base=new URL(address[0].toString().trim())
  assert.equal(base.hostname,'127.0.0.1')
  assert.match(await (await fetch(base)).text(),/Place pickup order/)
  async function connect(){
    const code=await (await fetch(new URL('/bridge.js',base))).text()
    const url=new URL(code.match(/\/api\/[0-9]+/)[0],base)
    return (body,origin=base.origin)=>fetch(url,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)})
  }
  const a=await connect(),b=await connect()
  const data={op:'place',key:'order-1',cart:{latte:2,bread:1},coupon:true,total:11000}
  assert.equal((await a(data,'https://example.org')).status,403)
  assert.equal((await a({op:'unknown'})).status,400)
  assert.equal((await a({op:'menu',pad:'x'.repeat(2049)})).status,413)
  assert.equal((await (await a(data)).json()).number,1)
  assert.deepEqual(await (await a(data)).json(),{number:1,total:11000})
  assert.deepEqual(await (await b(data)).json(),{number:2,total:11000})
})
