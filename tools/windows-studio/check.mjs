import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {generate,integerFormula} from './generate.mjs'

test('portable arithmetic excludes calls and unknown symbols',()=>{
 assert.equal(integerFormula('  return canvas - 2 * padding'),'(canvas - (2 * padding))')
 for(const line of ['  return pad','  return canvas - shadow','  return run()','  return 1.25','  return canvas / 2','  return canvas;','  return canvas ** 1','  return canvas\n  return 1']){
   assert.throws(()=>integerFormula(line))
 }
})
test('both native layout sources match the browser run and all expected values',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'shares-studio-'))
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}))
 await generate(dir,new URL('../../assets/framemint-250.json',import.meta.url))
 for(const file of ['Original.cs','LayoutRule.cs']){
   const saved=await readFile(new URL(file,import.meta.url),'utf8')
   assert.equal(await readFile(join(dir,file),'utf8'),saved.replace(/\r\n/g,'\n'))
 }
})
test('offline Windows Studio, compiler errors, DLL, console and two real GUI builds',{skip:process.platform!=='win32',timeout:125000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'shares-studio-'))
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}))
 const file=join(dir,'Studio.exe')
 const invoke=promisify(execFile)
 await invoke('python',[fileURLToPath(new URL('./build.py',import.meta.url)),file],{windowsHide:true,timeout:45000})
 await invoke(file,['--self-test'],{windowsHide:true,timeout:75000})
})
