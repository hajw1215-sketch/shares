import {parentPort,workerData} from 'node:worker_threads'
import ts from 'typescript'
import {build,run} from './core.mjs'
try{
 if(workerData.repair?.mode==='lab'){
  const {compileLab,simulate,validateLab}=await import('./lab-core.mjs')
  const {labRuntime}=await import('./bundle.mjs')
  validateLab(workerData)
  const flow=workerData.repair.flow===true
  const built=await compileLab(ts,workerData,await labRuntime(flow))
  const states=await simulate(built,workerData.repair.steps,flow)
  parentPort.postMessage({source:built.source,digest:built.digest,values:[],states})
 }else{
  const {source,digest,code}=await build(ts,workerData)
  const values=await run(code,workerData.cases)
  parentPort.postMessage({source,digest,values})
 }
}catch{parentPort.postMessage(null)}
