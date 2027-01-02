// A standalone loopback edition of the corrected pickup app. No host or pairing required.
import {createServer} from 'node:http'
import {isDeepStrictEqual} from 'node:util'
import {readSources,editSources,compile,build} from './build.mjs'
import {builds} from './pins.mjs'
import {shop} from './orders.mjs'
const files=editSources(await readSources(),{amount:'quantity',layout:'fluid'})
if(!isDeepStrictEqual(await build(files),builds[1]))throw Error('Review build pins first')
const script=await compile(files)
const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Moru · Pickup</title><link rel="stylesheet" href="/shop.css"><body>'+files[0]+'<script src="/shop.js"></script><script src="/bridge.js"></script></body></html>'
const bridge=client=>'('+function(endpoint){
  const {port1,port2}=new MessageChannel()
  port1.onmessage=async({data:{call,payload}})=>{
    if(!call)return
    let reply
    try{
      const result=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
      if(!result.ok)throw Error()
      reply=await result.json()
    }catch{reply={error:'connection',menu:[]}}
    if(reply.error==='connection')document.getElementById('notice').textContent='Could not reach the shop. Reload to retry.'
    port1.postMessage({call,reply})
  }
  window.postMessage('manual',location.origin,[port2])
}.toString()+')('+JSON.stringify('/api/'+client)+')'
const assets=new Map([['/',['text/html',html]],['/shop.css',['text/css',files[1]]],['/shop.js',['text/javascript',script]],['/bridge.js',['text/javascript',null]]])
const orders=shop()
let host,sequence=0
const clients=new Set()
const server=createServer(async(req,res)=>{
  function send(code,body='',type='text/plain'){
    res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Content-Security-Policy':"default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
    res.end(body)
  }
  if(req.headers.host!==host||req.headers['sec-fetch-site']==='cross-site')return send(403)
  if(req.method==='GET'&&assets.has(req.url)){
    const [type,content]=assets.get(req.url)
    if(req.url==='/bridge.js'){
      const client=String(++sequence)
      if(clients.size>=64)clients.delete(clients.keys().next().value)
      clients.add(client)
      return send(200,bridge(client),type)
    }
    return send(200,content,type)
  }
  const client=req.url.match(/^\/api\/(\d+)$/)?.[1]
  if(req.method!=='POST'||!clients.has(client))return send(404)
  if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return send(403)
  try{
    let buf=''
    req.setEncoding('utf8')
    for await(const chunk of req){buf+=chunk;if(buf.length>2048)return send(413)}
    send(200,JSON.stringify(orders.call(JSON.parse(buf),client)),'application/json')
  }catch{send(400)}
})
server.listen(0,'127.0.0.1',()=>{
  host='127.0.0.1:'+server.address().port
  console.log('http://'+host+'/')
})
