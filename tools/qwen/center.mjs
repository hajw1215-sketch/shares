import {startCenter} from '../../developer/center.mjs'
import {createEngine} from './engine.mjs'

if(!process.env.SHARES_REPORT_DEVICE)throw Error('Select a registered browser first.')
const projectEngine=await createEngine(process.env.SHARES_QWEN_GGUF)
const app=await startCenter(undefined,{...process.env,projectEngine})
if(app.setup){
  await app.close()
  throw Error('Set up your ShareS administrator before starting model trials.')
}
console.log('ShareS center with local Qwen project repairs',app.url)
process.once('SIGINT',()=>void app.close())
process.once('SIGTERM',()=>void app.close())
