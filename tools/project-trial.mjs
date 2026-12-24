// Run the three reviewed regressions on the selected, already-approved browser.
// No device, command, source file or credential can be supplied by the caller.
import {homedir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {reportTool} from '../developer/report-agent.mjs'

const cases=[['cafe',[32,36]],['dispatch',[1,96,4096]],['checkout',[2,8]]]
export async function trial(call,progress=console.log,pause=wait){
  let device
  async function inspect(name){
    const state=await call(name+'_status')
    device??=state.device
    if(!device||state.device!==device||!state.connected||!state.granted||!state.deviceApproval)
      throw Error('Connect the selected browser and check device approval.')
    return state.job
  }
  async function ready(name){
    if((await inspect(name))?.active)throw Error(name+' already has an active job.')
  }
  for(const [name] of cases)await ready(name)
  const results=[]
  for(const [name,expected] of cases){
    await ready(name)
    const {id}=await call(name)
    const deadline=Date.now()+260000
    let phase,seen=false
    try{
      while(true){
        const job=await inspect(name)
        if(job?.id===id){
          seen=true
          if(phase!==job.stage)progress(name+' / '+job.stage)
          phase=job.stage
          if(!job.active){
            const passed=job.results.map(row=>row.passed)
            if(phase!=='verified'||!job.priorApproval||!job.deviceApproval||
              JSON.stringify(passed)!==JSON.stringify(expected))
              throw Error(name+' did not verify with device approval.')
            results.push({project:name,passed,method:job.method??job.repair?.method})
            break
          }
        }else if(seen)throw Error('The active request changed.')
        if(Date.now()>deadline||(!seen&&Date.now()>deadline-250000))throw Error(name+' timed out.')
        await pause(600)
      }
    }catch(error){
      // Cancellation is scoped to this request even if the device changes.
      try{await call(name+'_cancel',{id})}catch{}
      throw error
    }
  }
  return results
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    if(process.argv.length!==2)throw Error('No arguments accepted.')
    const root=join(homedir(),'.shares','center')
    console.table(await trial((name,args)=>reportTool(root,name,args)))
  }catch(error){console.error(error.message);process.exitCode=1}
}
