import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomBytes} from 'node:crypto'
import {listener,controller,descriptor,checkPublisher} from './channel.mjs'
import {validateReport} from './native-cycle.mjs'
import {checkoutBuild,runPrices,sales,reference} from '../../developer/checkout-build.mjs'

const proof=JSON.parse(await readFile(new URL('../../assets/native-260.json',import.meta.url)))
const [bad,good]=proof.windowsHost
const receipt=({exe,version,values})=>({exe,version,values})
test('Windows receipts match both compiled modules and reference prices',async()=>{
 const first=await checkoutBuild('first')
 assert.equal(bad.kernel,first.digest)
 assert.equal(validateReport(bad,receipt(bad),runPrices(first)),2)
 assert.equal(validateReport(good,receipt(good),sales.map(reference)),8)
 assert.deepEqual([bad.exit,good.exit],[11,0])
 assert.equal(proof.pairedBrowserMatched,true)
 assert.equal(proof.msixInstalled,false)
 assert.notEqual(bad.exe,good.exe)
 for(const change of [{version:bad.version},{exe:bad.exe},{values:bad.values},{extra:'test'}])
    assert.throws(()=>validateReport(good,{...receipt(good),...change},good.values))
})
test('feed has no directory access and validates reports independently from downloads',async t=>{
 const token=randomBytes(32).toString('hex')
 let release=null
 const server=listener(token,()=>release,async data=>{
    assert.equal(validateReport(good,data,good.values),8)
    return 204
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 const base='http://127.0.0.1:'+server.address().port+'/ciao-win/'
 const post=(obj,key=token,type='application/json')=>fetch(base+'health',{method:'POST',
   headers:{authorization:'Bearer '+key,'Content-Type':type},body:JSON.stringify(obj)})
 assert.equal((await post(receipt(good),'incorrect')).status,403)
 assert.equal((await post(receipt(good),token,'text/plain')).status,415)
 assert.equal((await post(receipt(bad))).status,409)
 assert.equal((await post({data:'a'.repeat(700)})).status,409)
 assert.equal((await post(receipt(good))).status,204)
 assert.equal((await fetch(base+'Ciao.appinstaller')).status,404)
 release={name:'example.msix',xml:'<example/>',bytes:Buffer.from('12345678')}
 for(const name of ['channel.json','sign-request.msix','signed.msix','example.msix?path=other','Ciao.exe'])
   assert.equal((await fetch(base+name)).status,404)
 const head=await fetch(base+'example.msix',{method:'HEAD'})
 assert.equal(head.headers.get('content-length'),'8')
 assert.equal(await head.text(),'')
 const part=await fetch(base+'example.msix',{headers:{Range:'bytes=3-5'}})
 assert.equal(part.status,206)
 assert.equal(part.headers.get('content-range'),'bytes 3-5/8')
 assert.equal(await part.text(),'456')
 assert.equal((await fetch(base+'example.msix',{headers:{Range:'bytes=9-'}})).status,416)
 assert.equal(await (await fetch(base+'Ciao.appinstaller')).text(),release.xml)
})
test('idle and interrupted controllers cannot publish or confirm new builds',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ciao-test-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 const config={root,origin:'https://test.example.org',publisher:'CN=Test'}
 for(const origin of ['http://test.example.org','https://kiosk.example.invalid','https://test.example.org/extra'])
    await assert.rejects(controller({...config,origin}))
 const c=await controller(config)
 assert.equal(await c.status(receipt(good)),409)
 assert.equal(c.get(),null)
 await writeFile(join(root,'channel.json'),JSON.stringify({stage:'diagnosing'}))
 const next=await controller(config)
 await next.promote()
 assert.equal(next.get(),null)
 assert.equal(JSON.parse(await readFile(join(root,'channel.json'))).stage,'held')
})

test('feed binds a single x64 Ciao package to the configured publisher and version',()=>{
 const xml=descriptor('https://test.example.org','CN=Demo & "Co"',good.version)
 assert.ok(xml.includes('Publisher="CN=Demo &amp; &quot;Co&quot;"'))
 assert.ok(xml.includes('Uri="https://test.example.org/ciao-win/Ciao-'+good.version+'.msix"'))
 assert.equal(xml.match(/<MainPackage /g).length,1)
 assert.throws(()=>descriptor('https://test.example.org','CN=Demo','2.6.1.0/extra'))
})

test('host signing requires one certificate and an HTTPS timestamp authority',async()=>{
 const id='a'.repeat(40)
 await assert.rejects(checkPublisher('CN=Test','auto','https://example.org'),{code:'ERR_ASSERTION'})
 for(const url of ['http://example.org','https://other@example.org','https://example.org/#test'])
   await assert.rejects(checkPublisher('CN=Test',id,url),{code:'ERR_ASSERTION'})
})
