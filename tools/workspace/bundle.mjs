import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
export async function worker(){
 const result=await build({entryPoints:[fileURLToPath(new URL('worker.mjs',import.meta.url))],
 bundle:true,define:{'globalThis.process':'undefined',LAB_RUNTIME:JSON.stringify(await labRuntime()),FLOW_RUNTIME:JSON.stringify(await labRuntime(true))},external:['module'],write:false,minify:true,platform:'browser',format:'iife',target:'es2022',logLevel:'silent'})
 return result.outputFiles[0].contents
}

let bundled
export function orbit(){
 return bundled??=bundleOrbit()
}
export const appUrl=name=>fileURLToPath(new URL('../../projects/orbit/'+name,import.meta.url))
async function bundleOrbit(){
 const result=await build({entryPoints:[appUrl('receiver.jsx')],nodePaths:[fileURLToPath(new URL('node_modules',import.meta.url))],
   bundle:true,write:false,minify:true,platform:'browser',format:'iife',globalName:'ShareSOrbit',target:'es2022'})
 const css=await readFile(appUrl('orbit.css'))
 const version=createHash('sha256').update(result.outputFiles[0].contents).update(css).digest('hex')
 const js=Buffer.from(result.outputFiles[0].text+'\nconst orbitVersion="'+version+'";\n')
 return {version,js,css}
}

export async function labRuntime(flow=false){
 const r=await build({entryPoints:[fileURLToPath(new URL(flow?'flow-runtime.js':'lab-runtime.js',import.meta.url))],
   bundle:true,write:false,minify:true,platform:'browser',format:'iife',globalName:'Lab',target:'es2022'})
 return r.outputFiles[0].text
}
