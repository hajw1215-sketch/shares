'use strict'
importScripts('/cafe-typescript.js')
async function hash(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
}
self.onmessage=async({data:files})=>{
  try{
    if(!Array.isArray(files)||files.length!==5||files.some(s=>typeof s!=='string'||s.length>16384))throw Error()
    const source=await hash(JSON.stringify(files))
    if(!['7idO+JshuBmakX1DQvHDyriCh+MQ+vU3LygWwKaw9Kc=','RuRZuhOGa+52srX1r0qqoK+G+en6ziRjrmxBR7inEWo='].includes(source))throw Error()
    const result=ts.transpileModule(files.slice(2).join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.None,newLine:ts.NewLineKind.LineFeed,removeComments:true},reportDiagnostics:true})
    if(result.diagnostics?.length)throw Error()
    const bundle=[files[0],files[1],result.outputText]
    const hashes={script:await hash(bundle[2]),style:await hash(bundle[1]),source,output:await hash(JSON.stringify(bundle))}
    self.postMessage({bundle,hashes})
  }catch{self.postMessage(null)}
}
