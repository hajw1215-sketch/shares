import {parentPort,workerData} from 'node:worker_threads'
import {evaluate} from '../docs/dispatch-worker.js'
if(parentPort)parentPort.postMessage(await evaluate(workerData,'stress'))
