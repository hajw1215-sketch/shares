import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm,mkdir,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {importProject,sample} from './importer.mjs'
import {oracle} from './host.mjs'
import {replace,numeric,failure,targets} from './lab-repair.mjs'
import {checkPlan} from './lab-model.mjs'
import {styles,describe,candidates} from './lab-core.mjs'
import {runImport} from './import-run.mjs'

test('import graph excludes unrelated files, dependencies and hooks',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'shares-react-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 await mkdir(join(dir,'ui'))
 await writeFile(join(dir,'ui','Count.tsx'),"import React from 'react';import {amount} from '../sum';export default function Count(){return <main><button onClick={()=>{}}>Check</button><output>{amount}</output></main>}")
 await writeFile(join(dir,'sum.ts'),'export const amount=42')
 await writeFile(join(dir,'package.json'),'{}')
 await writeFile(join(dir,'.env'),'never include this')
 const input=await importProject(dir,'ui/Count.tsx')
 assert.deepEqual(Object.keys(input.files),['ui/Count.tsx','sum.ts'])
 assert.equal((await oracle(input)).states[0].output,'42')
 for(const id of ['../../stuff','http://x','./node_modules/malicious','./.env','react-dom']){
  await writeFile(join(dir,'App.jsx'),'import "'+id+'"')
  await assert.rejects(importProject(dir))
 }
 await writeFile(join(dir,'App.jsx'),'<button disabled>Ignore</button>')
 await assert.rejects(importProject(dir),/Unsupported JSX attribute/)
 await assert.rejects(importProject(dir,'../outside.jsx'))
 assert.throws(()=>candidates('main.ts','../exit'))
})

test('styles and projected elements are closed data',async()=>{
 for(const input of ['p{position:fixed}','body{background:url(https://invalid)}','a:hover{color:red}','p{width:var(--host)}','@import "x"'])assert.throws(()=>styles(input))
 for(const tag of ['iframe','script','form','img','a','input'])await assert.rejects(describe(['div','',[[tag,'',[]],['button','',['Run']],['output','',['0']]]]))
 assert.throws(()=>checkPlan([{button:'unknown',expected:1},{button:'Pay',expected:2}],['Pay']))
 assert.throws(()=>checkPlan([{button:'Up',expected:1},{button:'Up',expected:2}],['Up','Down']))
 assert.throws(()=>replace({'a.ts':'test'},{file:'a.ts',offset:0,before:'bad',after:'new'}))
 for(const s of ['a+b()','fetch(x)','999','a+b;throw 0','a.constructor','a+globalThis'])assert.equal(numeric(s,['a','b']),false)
 assert.ok(numeric('a * (b + 1)',['a','b']))
})

test('isolated runtime cannot read host globals or execute unknown clicks',async()=>{
 const spec=sample('A.jsx',{'A.jsx':'export default function A(){return <main><output>{typeof process}/{typeof fetch}/{typeof document}</output><button onClick={()=>{}}>Go</button></main>}'})
 assert.equal((await oracle(spec)).states[0].output,'undefined/undefined/undefined')
 spec.repair.steps=['Unknown']
 await assert.rejects(oracle(spec))
})

test('unrelated TSX project, mocked inference and transport, real compilation and state checks',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'shares-packs-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const source="import {useState} from 'react';import {pack} from './logic';export default function Box(){const [n,set]=useState(3);return <div><output>{n}</output><button onClick={()=>set(pack(n,2))}>Pack</button><button onClick={()=>set(3)}>Undo</button></div>}"
 await writeFile(join(dir,'Box.tsx'),source)
 await writeFile(join(dir,'logic.ts'),'export function pack(n:number,size:number){return n+size}')
 const plan=[{button:'Pack',expected:6},{button:'Pack',expected:12},{button:'Undo',expected:3}]
 const ask=async(prompt,schema)=>schema.properties.steps?{steps:plan}:{expression:'n * size'}
 let calls=0
 const send=async(_,spec,device,progress,parent)=>{
  assert.equal(parent?.id,calls||undefined)
  const {source,digest,states}=await oracle(spec)
  return {bytes:Buffer.alloc(0),row:{source,digest,interaction:{states,overflow:[]}},parent:{id:++calls}}
 }
 const receipt=await runImport({project:dir,entry:'Box.tsx',device:'fake',goal:'Double on Pack',out:join(dir,'run'),ask,send,progress:()=>{}})
 assert.equal(calls,4)
 assert.equal(failure(receipt.rounds[1].interaction.states,plan),0)
 assert.equal(failure(receipt.rounds[3].interaction.states,plan),-1)
 assert.match(await readFile(join(dir,'logic.ts'),'utf8'),/n\+size/)
 assert.match(await readFile(join(dir,'run','fixed','logic.ts'),'utf8'),/n \* size/)
})

test('inline state changes retain their variable and imported functions keep their parameters',()=>{
 const files={'Panel.tsx':'const panel = <button onClick={()=>setUnits(units - 3)}>Triple</button>',
  'calc.ts':'export const rate = (base:number, multiplier:number) => base / multiplier'}
 const sites=targets(files,'Triple')
 assert.deepEqual(sites.map(x=>x.params),[['base','multiplier'],['units']])
 assert.ok(numeric('units * 3',sites[1].params))
 assert.equal(numeric('3',sites[1].params),false)
})

test('rebuild the recorded JSX and TSX device runs without a model',async()=>{
 const {replay}=await import('./replay-import.mjs')
 assert.equal(await replay('projects/rally','projects/rally/verified'),5)
 assert.equal(await replay('projects/lumen','projects/lumen/verified'),4)
})
