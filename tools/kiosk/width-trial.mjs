import {writeMailbox} from '../../developer/report-agent.mjs'
import {randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {readFile,writeFile} from 'node:fs/promises'

const [label,out]=process.argv.slice(2)
const root=join(homedir(),'.shares','center','frame')
const read=async()=>JSON.parse(await readFile(join(root,'state.json'),'utf8'))
const s=await read(),id=randomUUID()
if(!label||!out||s.device!==label||!s.available||s.active||!s.boarding||Date.now()-s.updated>10000)
 throw Error('Expected an idle, approved Night Express browser and a receipt path')
await writeMailbox(join(root,'request.json'),{nonce:s.nonce,id,at:Date.now(),kind:'width'},true)
let last
for(let n=0;n<520;n++){
 await wait(250)
 const state=await read()
 if(state.nonce!==s.nonce||state.device!==label)throw Error('Session changed')
 const j=state.job
 if(j?.id!==id){if(n>60)throw Error('Not accepted');continue}
 if(j.stage!==last){
  console.log(j.events.at(-1),j.results.at(-1)??'',j.policy?.edit??'')
  last=j.stage
 }
 if(state.active)continue
 if(last!=='verified'||j.policy?.method!=='local-source'||j.results.length!==2||j.results[0].passed||!j.results[1].passed)throw Error(last)
 const {events,control,results,policy,started}=j
 await writeFile(out,JSON.stringify({dateUTC:new Date(started).toISOString().slice(0,10),events,control,results,policy},null,2)+'\n',{flag:'wx'})
 break
}
if(last!=='verified')throw Error('No result')
