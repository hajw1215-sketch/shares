import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { tailscale,scopedSDP,overlay } from '../shared/screen.mjs'

const key=()=>randomBytes(24).toString('hex')
export function room({self,peer,check=tailscale,now=Date.now}) {
  let entry,lastSeen=0
  function expire() {
    if (entry && (now()>=entry.end || now()-entry.pulse>16000 || now()-lastSeen>16000)) entry=null
  }
  const timer=setInterval(expire,1000)
  timer.unref()
  async function remote({action,id,name,offer,detail}) {
    expire()
    if (!/^[a-f0-9]{48}$/.test(id)) return {state:'closed'}
    if (action==='stop') {
      if (entry?.id===id) entry=null
      return {state:'closed'}
    }
    if (!await check(self,peer)) {entry=null;return {state:'network'}}
    expire()
    if (action==='start') {
      if (!/^[a-z][a-z0-9_.-]{2,31}$/.test(name) || typeof name!=='string') throw Error('Invalid actor')
      if (entry) return {state:'busy'}
      if (now()-lastSeen>10000) return {state:'absent'}
      entry={id,name,offer:scopedSDP(offer,'recvonly',peer),pulse:now(),end:now()+90000,state:'pending'}
    }
    if (!entry || entry.id!==id || !['start','poll'].includes(action)) return {state:'closed'}
    entry.detail=detail===true
    entry.pulse=now()
    const {state,answer,end}=entry
    if (state==='denied') entry=null
    return {state,answer,remaining:end-now()}
  }
  function local({action,id,answer}) {
    expire()
    lastSeen=now()
    if (action==='status') {
      if (!entry || entry.state==='denied') return {state:'idle'}
      const {id,name,state,end,offer}=entry
      return {id,name,state,detail:entry.detail,remaining:end-now(),offer:state==='pending'?offer:undefined}
    }
    if (!entry || entry.id!==id) throw Error('Expired')
    if (action==='answer' && entry.state==='pending') {
      entry.answer=scopedSDP(answer,'sendonly',self)
      entry.state='sharing'
      entry.end=now()+600000
    } else if (action==='stop') {
      entry={id,pulse:now(),end:now()+16000,state:'denied'}
    } else throw Error('Invalid action')
    return {state:entry.state}
  }
  return {remote,local,ready:()=>now()-lastSeen<=10000 && lastSeen!==0,close(){clearInterval(timer);entry=null;lastSeen=0}}
}

export async function openScreen(env) {
  const self=env.SHARES_BIND_ADDRESS,peer=env.SHARES_CENTER_ADDRESS
  if (!overlay(self) || !overlay(peer) || self===peer) throw Error('Pair the two Tailscale addresses first.')
  const html=await readFile(new URL('./share.html',import.meta.url))
  const script=await readFile(new URL('./share.js',import.meta.url))
  const quality=await readFile(new URL('../docs/quality.js',import.meta.url))
  const session=room({self,peer})
  const token=key()
  const server=createServer(async(req,res)=>{
    const send=(code,data='',type='text/plain')=>{
      res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Permissions-Policy':'camera=(), microphone=(), display-capture=(self)',
        'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob:; base-uri 'none'; form-action 'none'"})
      res.end(data)
    }
    const host='127.0.0.1:'+server.address().port
    if (req.headers.host!==host || req.headers['sec-fetch-site']==='cross-site') return send(403)
    if (req.method==='GET' && req.url==='/') return send(200,html,'text/html')
    if (req.method==='GET' && req.url==='/quality.js') return send(200,quality,'text/javascript')
    if (req.method==='GET' && req.url==='/share.js') return send(200,script,'text/javascript')
    if (req.method!=='POST' || req.url!=='/consent' || req.headers.origin!=='http://'+host ||
        req.headers.authorization!=='Bearer '+token || req.headers['content-type']!=='application/json') return send(403)
    try {
      let raw=''
      for await(const chunk of req) {
        raw+=chunk
        if (raw.length>25000) throw Error()
      }
      const result=session.local(JSON.parse(raw))
      send(200,JSON.stringify({...result,peer}),'application/json')
    } catch { send(409) }
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return {url:'http://127.0.0.1:'+server.address().port+'/#'+token,ready:session.ready,remote:session.remote,
    close(){session.close();server.close();server.closeAllConnections()}}
}
