import {createHash} from 'node:crypto'
import wabt from 'wabt'
import {loadProject,propose} from '../workspace/project.mjs'
import {patch} from '../workspace/core.mjs'
import {integerFormula} from '../windows-studio/generate.mjs'
import {fileURLToPath} from 'node:url'

const base=fileURLToPath(new URL('../../projects/framemint/',import.meta.url))
let tool
const check=x=>{if(!x)throw Error('Unexpected FrameMint build')}
export async function load(){return loadProject(base)}
export async function compile(project,files){
  // A bounded renderer ABI. The compiler lowers a checked affine formula to WebAssembly.
  const formula=integerFormula(files['inset.ts'].split('\n')[1])
  const ts=await import('../workspace/host.mjs')
  const cases=[]
  for(const w of [480,720,1080,1280,1920,2560,3840])for(const p of [0,1,12,24,36,48,60,72,96,108,120,144,160,180,200,224])cases.push([w,p,1,1])
  const proof=await ts.oracle({...project,files,cases})
  const coefficient=[1,2].find(k=>cases.every(([w,p],i)=>proof.values[i]===w-k*p+2*p))
  check(coefficient && (coefficient===1 ? formula==='(canvas - padding)' :
    ['(canvas - (2 * padding))','(canvas - (padding * 2))','((canvas - padding) - padding)','(canvas - (padding + padding))'].includes(formula)))
  const api=await (tool??=wabt())
  const parsed=api.parseWat('frame.wat','(module (func (export "content") (param i32 i32) (result i32) (i32.sub (local.get 0) (i32.mul (i32.const '+coefficient+') (local.get 1)))))')
  try{
    parsed.validate()
    const raw=Buffer.from(parsed.toBinary({write_debug_names:false}).buffer)
    const digest=createHash('sha256').update(raw).digest('hex')
    const {content}=new WebAssembly.Instance(new WebAssembly.Module(raw)).exports
    const expected=project.cases.map(([w,p,x,y])=>[content(w,p),Math.floor(content(w,p)*y/x)+2*p])
    const build=await ts.oracle({...project,files})
    check(expected.every((v,i)=>v[1]===build.values[i]))
    return {source:build.source,digest,expected,checks:cases.length,bytes:raw.toString('base64')}
  }finally{parsed.destroy()}
}
export async function repair(engine,project,files,observed,signal){
 const edit=await propose(engine,project,files,observed.map(row=>row[1]),signal)
 const next=patch(files,edit),build=await compile(project,next)
 check(build.expected.every(([w,h],i)=>h===project.expected[i] && w===project.cases[i][0]-2*project.cases[i][1]))
 return {files:next,build,edit}
}
