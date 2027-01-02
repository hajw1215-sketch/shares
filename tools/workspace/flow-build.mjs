import {build} from 'vite'
import ts from 'typescript'
import {sample} from './importer.mjs'
import {ensure,validateLab,styles,candidates} from './lab-core.mjs'
import {hash} from './core.mjs'
import {fileURLToPath} from 'node:url'

export function flowSpec(entry,files,steps){
 const spec=sample(entry,files)
 spec.repair={mode:'lab',flow:true,steps}
 validateLab(spec)
 return spec
}
// Give Vite only a closed in-memory module graph. Do not load the target's
// vite.config, env files, npm dependencies, public directory or package scripts.
export async function pack(input,steps){
 const {entry,files}=input
 validateLab(input)
 const modules=new Map(),css=[]
 for(const [file,source] of Object.entries(files)){
  if(file.endsWith('.css')){
   styles(source)
   css.push(source)
   modules.set(file,'export {}')
   continue
  }
  const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true)
  function check(node){
   ensure(!ts.isMetaProperty(node)&&node.kind!==ts.SyntaxKind.ImportKeyword&&
    !ts.isNewExpression(node)&&!(ts.isIdentifier(node)&&['require','process','Worker','URL'].includes(node.text)),'Unsupported module feature')
   ts.forEachChild(node,check)
  }
  check(ast)
  const r=ts.transpileModule(source,{fileName:file,reportDiagnostics:true,compilerOptions:{
   module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020,removeComments:true
  }})
  ensure(!r.diagnostics.length,'Invalid syntax in '+file)
  modules.set(file,r.outputText)
 }
 const suffix='.source.js',prefix='\0shares:'
 const graph={
  name:'shares-graph',enforce:'pre',
  resolveId(id,from){
   if(!from){ensure(id==='shares-entry');return prefix+entry+suffix}
   if(id==='react')return {id,external:true}
   ensure(from.startsWith(prefix))
   const file=candidates(from.slice(prefix.length,-suffix.length),id).find(name=>modules.has(name))
   ensure(file,'Missing source '+id)
   return prefix+file+suffix
  },
  load(id){
   ensure(id.startsWith(prefix)&&modules.has(id.slice(prefix.length,-suffix.length)))
   return modules.get(id.slice(prefix.length,-suffix.length))
  }
 }
 const r=await build({root:fileURLToPath(new URL('.',import.meta.url)),configFile:false,envFile:false,
  publicDir:false,logLevel:'silent',plugins:[graph],define:{},build:{write:false,copyPublicDir:false,
  minify:false,cssMinify:false,target:'es2022',modulePreload:false,lib:{entry:'shares-entry',formats:['cjs'],fileName:'shop'},
  rolldownOptions:{input:'shares-entry',output:{exports:'named'}}}})
 const output=(Array.isArray(r)?r:[r]).flatMap(x=>x.output)
 ensure(output.length===1&&output[0].type==='chunk','Unexpected Vite output')
 const artifact={'shop.js':output[0].code,'skin.css':css.join('\n')}
 return {spec:flowSpec('shop.js',artifact,steps),original:await hash(files),artifact:await hash(artifact)}
}
