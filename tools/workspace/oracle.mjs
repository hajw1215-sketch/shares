import {parentPort,workerData} from 'node:worker_threads'
import ts from 'typescript'
import {build,run} from './core.mjs'
try{
 const {source,digest,code}=await build(ts,workerData)
 const values=await run(code,workerData.cases)
 parentPort.postMessage({source,digest,values})
}catch{parentPort.postMessage(null)}
