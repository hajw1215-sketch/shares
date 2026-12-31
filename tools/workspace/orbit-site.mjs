import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import {mkdir,copyFile} from 'node:fs/promises'
import {appUrl} from './bundle.mjs'
import {replay} from './replay-orbit.mjs'

if(!process.argv[2])throw Error('Provide a new output directory')
const output=resolve(process.argv[2])
await replay()
await mkdir(output)
await copyFile(fileURLToPath(new URL('node_modules/react/LICENSE',import.meta.url)),join(output,'REACT-LICENSE.txt'))
for(const asset of ['index.html','orbit.css','run.css'])await copyFile(appUrl(asset),join(output,asset))
for(let i=0;i<5;i++){
 const name='frame-'+i+'.webp'
 await copyFile(appUrl('verified/'+name),join(output,name))
}
await build({entryPoints:[appUrl('site.jsx')],bundle:true,minify:true,platform:'browser',
 nodePaths:[fileURLToPath(new URL('node_modules',import.meta.url))],
 format:'iife',legalComments:'linked',target:'es2022',outfile:join(output,'app.js')})
