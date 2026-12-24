// Read-only loopback view for recording project runs without exposing pairing data.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {reportTool} from '../developer/report-agent.mjs'
const html=await readFile(new URL('./dispatch-monitor.html',import.meta.url))
const js=await readFile(new URL('./dispatch-monitor.js',import.meta.url))
let host
const server=createServer(async(req,res)=>{
  const reply=(code,body,type='text/plain')=>{
    res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'})
    res.end(body)
  }
  if(req.headers.host!==host||req.method!=='GET'||req.headers['sec-fetch-site']==='cross-site')return reply(403,'')
  if(['/','/?ko'].includes(req.url))return reply(200,html,'text/html')
  if(req.url==='/monitor.js')return reply(200,js,'text/javascript')
  if(req.url!=='/run')return reply(404,'')
  try{
    const {job,connected,granted}=await reportTool(join(homedir(),'.shares','center'),'dispatch_status')
    const state=job&&{stage:job.stage,events:job.events,method:job.method,prior:job.priorApproval,
      results:job.results.map(({digest,passed,count,subsets,failed})=>({digest,passed,count,subsets,failed}))}
    reply(200,JSON.stringify({connected,granted,state}),'application/json')
  }catch{reply(503,'')}
})
server.listen(0,'127.0.0.1',()=>{
  host='127.0.0.1:'+server.address().port
  console.log('http://'+host+'/')
})
