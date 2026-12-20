// Regenerate the offline-compatible reader and the public demo matrix after npm ci.
import { readFile,writeFile } from 'node:fs/promises'
import { invitationQR } from '../developer/qr.mjs'
const read = path=>readFile(new URL('../'+path,import.meta.url),'utf8')
const license = await read('node_modules/jsqr/LICENSE')
const source = await read('node_modules/jsqr/dist/jsQR.js')
const file = '/* jsQR 1.4.0, Apache-2.0. Vendored from npm, whitespace normalized.\n'+license+'\n*/\n;'+source
const qr = invitationQR({id:'04',code:'DEMO-04'})
const rows = Array.from({length:qr.getModuleCount()},(_,y)=>
  Array.from({length:qr.getModuleCount()},(_,x)=>Number(qr.isDark(y,x))).join(''))
await writeFile(new URL('../docs/qr-reader.js',import.meta.url),
  file.split(/\r?\n/).map(line=>line.trimEnd()).join('\n').trim()+'\n;const demoMatrix = '+JSON.stringify(rows)+'\n')
