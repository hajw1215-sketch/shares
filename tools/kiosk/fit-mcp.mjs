// Local stdio bridge for a single reviewed browser sample. No command, file,
// URL, HTML, screenshot, or provider arguments are accepted.
import {createInterface} from 'node:readline'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {randomUUID} from 'node:crypto'
import {loadMailbox,writeMailbox} from '../../developer/report-agent.mjs'

const idPattern='^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
const idOK=x=>typeof x==='string'&&new RegExp(idPattern).test(x)
const tools=[
 ['shares_fit_status','Check availability and latest boarding pass result. Match the returned id. No host starts and no device changes.',true],
 ['shares_fit_run','Run one fixed boarding-pass canvas test in the host-selected approved workspace. Poll shares_fit_status for the matching id. Only sample dimensions and a pass flag return.',false],
 ['shares_fit_cancel','Stop only the active boarding pass sample matching id.',false]
].map(([name,description,readOnlyHint])=>{
 const cancel=name.endsWith('_cancel')
 return {name,description,inputSchema:{type:'object',properties:cancel?{id:{type:'string',pattern:idPattern}}:{},required:cancel?['id']:[],additionalProperties:false},
   annotations:{readOnlyHint,destructiveHint:false,openWorldHint:!readOnlyHint}}
})
function check(ok){if(!ok)throw Error('Unavailable')}
export async function callFit(root,name,args={}){
 check(tools.some(t=>t.name===name)&&args&&typeof args==='object'&&!Array.isArray(args))
 const cancel=name==='shares_fit_cancel',status=name==='shares_fit_status'
 check(cancel?Object.keys(args).length===1&&idOK(args.id):Object.keys(args).length===0)
 const row=await loadMailbox(join(root,'state.json'))
 if(!row||!idOK(row.nonce)||!Number.isSafeInteger(row.updated)||Math.abs(Date.now()-row.updated)>15000){
   if(status)return {available:false,reason:'Host missing or stale. Start the preview host.'}
   throw Error('Offline')
 }
 const available=row.available===true&&row.boarding===true
 const active=row.active===true
 const job=row.job?.kind==='boarding'?row.job:null
 if(status){
   if(!job)return {available,active}
   const {id,stage,results,control,policy,events}=job
   return {available,active,id,stage,control,results,method:policy?.method,elapsedMs:events.at(-1)?.[1]}
 }
 check(cancel?active&&job?.id===args.id:available&&row.active===false)
 const id=cancel?args.id:randomUUID()
 await writeMailbox(join(root,'request.json'),{nonce:row.nonce,at:Date.now(),kind:'boarding',...(cancel?{stop:id}:{id})},true)
 return {id,state:cancel?'cancel-requested':'submitted'}
}

export async function serve(root){
 const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
 let ready=false
 const emit=obj=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...obj})+'\n')
 for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
   let msg
   try{check(line.length<16384);msg=JSON.parse(line)}
   catch{emit({id:null,error:{code:-32700,message:'Invalid JSON'}});continue}
   const {method,id,params}=msg??{}
   if(id===undefined)continue
   const send=result=>emit({id,result})
   const error=code=>emit({id,error:{code,message:'Invalid method or parameters'}})
   if(msg?.jsonrpc!=='2.0'){error(-32600);continue}
   if(method==='initialize'){
     ready=true
     send({protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo:{name:'shares-fit',version:'1.0.0'}})
   }else if(method==='ping')send({})
   else if(!ready)error(-32600)
   else if(method==='tools/list')send({tools})
   else if(method==='tools/call'){
     if(!tools.some(t=>t.name===params?.name)){error(-32602);continue}
     try{
       const value=await callFit(root,params.name,params.arguments)
       send({content:[{type:'text',text:JSON.stringify(value)}]})
     }catch{send({isError:true,content:[{type:'text',text:'Check approval, active test, host freshness and arguments.'}]})}
   }else error(-32601)
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
 await serve(join(homedir(),'.shares','center','frame'))
