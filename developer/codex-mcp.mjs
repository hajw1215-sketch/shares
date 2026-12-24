// ShareS 2.3 local STDIO adapter. Local file protocol only, no listening port.
import {createInterface} from 'node:readline'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {reportTool} from './report-agent.mjs'
const dir=join(homedir(),'.shares','center')
const schema=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const tools=[
  {name:'shares_cafe_status',description:'Read the pickup web service build and responsive screen test receipts.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
  {name:'shares_cafe',description:'Request the approved café web project only. Compile in the registered browser, test orders, repair and retest.',inputSchema:schema({})},
  {name:'shares_cafe_cancel',description:'Stop an active café run.',inputSchema:schema({id:{type:'string',pattern:'^[a-f0-9-]{36}$'}})},
  {name:'shares_dispatch_status',description:'Read the dispatch project approval, build progress and verified test counts.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
  {name:'shares_dispatch',description:'Build the bundled dispatch planner, run its tests and repair on the registered browser. Runs use device approval or a saved Dispatch grant. No code or file inputs.',inputSchema:schema({})},
  {name:'shares_dispatch_cancel',description:'Stop an active dispatch run.',inputSchema:schema({id:{type:'string',pattern:'^[a-f0-9-]{36}$'}})},
  {name:'shares_checkout_status',description:'Inspect the selected laptop and its latest kiosk test results.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
  {name:'shares_checkout',description:'Use device approval or a single confirmation for kiosk discount testing, repair and retest in an isolated browser worker. No custom code or inputs.',inputSchema:schema({})},
  {name:'shares_checkout_cancel',description:'Cancel a pending kiosk test on the selected device.',inputSchema:schema({id:{type:'string',pattern:'^[a-f0-9-]{36}$'}})},
  {name:'shares_status',description:'Read the selected ShareS device and latest local-report receipt.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
  {name:'shares_request',description:'Offer a sales CSV summary to the selected ShareS device for local approval. No file contents leave that device. Always check status after submitting.',inputSchema:schema({
    mode:{type:'string',enum:['daily','product']},source:{type:'string',enum:['sample','local']}
  })},
  {name:'shares_cancel',description:'Withdraw an offered or queued ShareS report before local approval.',inputSchema:schema({id:{type:'string',pattern:'^[a-f0-9-]{36}$'}})}
]
const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
function emit(data){process.stdout.write(JSON.stringify(data)+'\n')}
let initialized=false
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  let msg
  try{if(line.length>16384)throw Error();msg=JSON.parse(line)}
  catch{emit({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid JSON'}});continue}
  const {method,params,id}=msg??{}
  if(id===undefined)continue
  const send=result=>emit({id,jsonrpc:'2.0',result})
  const error=code=>emit({id,jsonrpc:'2.0',error:{code,message:'Invalid method or parameters'}})
  if(msg?.jsonrpc!=='2.0'){error(-32600);continue}
  if(method==='initialize'){
    initialized=true
    send({protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
      capabilities:{tools:{}},serverInfo:{name:'shares-report',version:'2.3.1'}})
  }else if(method==='ping')send({})
  else if(!initialized)error(-32600)
  else if(method==='tools/list')send({tools})
  else if(method==='tools/call'){
    if(!tools.some(t=>t.name===params?.name)){error(-32602);continue}
    try{
      const value=await reportTool(dir,params.name.slice(7),params.arguments??{})
      send({content:[{type:'text',text:JSON.stringify(value)}]})
    }catch{
      send({isError:true,content:[{type:'text',text:'Unavailable. Check host status, active request, scope and input.'}]})
    }
  }else error(-32601)
}
