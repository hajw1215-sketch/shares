import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
export async function worker(){
 const result=await build({entryPoints:[fileURLToPath(new URL('worker.mjs',import.meta.url))],
 bundle:true,define:{'globalThis.process':'undefined'},external:['module'],write:false,minify:true,platform:'browser',format:'iife',target:'es2022',logLevel:'silent'})
 return result.outputFiles[0].contents
}
