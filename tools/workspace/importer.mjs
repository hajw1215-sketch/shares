import ts from 'typescript'
import {lstat,readFile,realpath} from 'node:fs/promises'
import {join,relative,resolve} from 'node:path'
import {ensure,pathOK,candidates,validateLab} from './lab-core.mjs'

export function sample(entry,files,steps=[]){
 const spec={name:'React Lab',files,entry,repair:{mode:'lab',steps},cases:[],expected:[],change:null}
 validateLab(spec)
 return spec
}
// Import only reachable source. Never invoke the project's package manager,
// compiler configuration, loaders, script hooks or project-supplied dependencies.
export async function importProject(directory,entry,flow=false){
 const root=await realpath(resolve(directory)),files={}
 async function exists(file){
  ensure(pathOK(file)&&!file.split('/').some(x=>/^(?:node_modules|dist|build|vendor|coverage|con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(x)))
  let here=root
  for(const part of file.split('/')){
   here=join(here,part)
   const info=await lstat(here).catch(e=>{if(e.code!=='ENOENT')throw e})
   if(!info)return false
   ensure(!info.isSymbolicLink()&&(info.isDirectory()||info.isFile()&&info.nlink===1&&info.size<=16384),'Invalid source file')
  }
  ensure(relative(root,await realpath(here)).replaceAll('\\','/')===file,'Unexpected path')
  return (await lstat(here)).isFile()
 }
 async function find(options){
  for(const file of options)if(await exists(file))return file
  throw Error('No matching source file for '+options[0])
 }
 async function visit(file){
  if(Object.hasOwn(files,file))return
  ensure(Object.keys(files).length<24)
  const source=files[file]=await readFile(join(root,file),'utf8')
  ensure(!source.includes('\0')&&JSON.stringify(files).length<=32768)
  if(file.endsWith('.css'))return
  const program=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true)
  // Avoid reporting a pass after dropping a control's disabled state,
  // visibility or inline styles in the restricted DOM projection.
  function inspect(node){
   if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
    if(/^[a-z]/.test(node.tagName.getText()))for(const attr of node.attributes.properties){
     const key=attr.name?.getText()
     ensure(flow&&node.tagName.getText()==='input'&&['value','onChange'].includes(key)||['key','className','onClick','type','title','id','role'].includes(key)||/^aria-/.test(key),'Unsupported JSX attribute')
    }
   }
   ts.forEachChild(node,inspect)
  }
  inspect(program)
  for(const statement of program.statements){
   if(!statement.moduleSpecifier||statement.isTypeOnly)continue
   const id=statement.moduleSpecifier.text
   if(id!=='react')await visit(await find(candidates(file,id)))
  }
 }
 const first=await find(entry?[entry]:['src/App.tsx','src/App.jsx','src/App.js','App.tsx','App.jsx','App.js'])
 await visit(first)
 return sample(first,files)
}
