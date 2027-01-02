// Bounded, foreground, single submission. Never grant access or replay an order.
import {homedir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {loadMailbox,writeMailbox} from '../../developer/report-agent.mjs'
const device=process.argv[2],root=join(homedir(),'.shares','center','report-agent')
if(!device)throw Error('Select the exact registered label')
const deadline=Date.now()+180000
let run,submitted,previous
const id=randomUUID()
while(Date.now()<(submitted?submitted+250000:deadline)){
 const state=await loadMailbox(join(root,'cafe.json'))
 if(!state||state.device!==device||!state.granted||Date.now()-state.updated>15000)throw Error('Approval or live host unavailable')
 run??=state.run
 if(run!==state.run)throw Error('Host changed')
 if(!submitted){
  if(state.job?.active)throw Error('Busy')
  if(state.connected&&state.kioskReady){
   submitted=Date.now()
   await writeMailbox(join(root,'cafe-command.json'),{action:'cafe_ready',id,run,at:submitted},true)
  }
 }else if(state.job?.id===id){
  const j=state.job
  if(previous!==j.stage)console.log(j.stage,j.method??'',j.results.map(r=>r.passed))
  previous=j.stage
  if(!j.active){
   if(j.stage!=='verified')throw Error('Stopped without replay')
   break
  }
 }else if(Date.now()-submitted>10000)throw Error('No matching job')
 await wait(1000)
}
if(!submitted)console.log('No compatible receiver in 180 seconds. Nothing submitted.')
else if(previous!=='verified')throw Error('No verified completion')
