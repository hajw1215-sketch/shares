import { randomBytes } from 'node:crypto'
import { overlay,tailscale,scopedSDP } from '../shared/screen.mjs'

// Per-device operator grants deliberately expire with the management process.
// The remote peer never receives the user's console bearer token.
export function screenBroker({sources,devices,audit,check=tailscale,now=Date.now}) {
  const grants=new Set(),sessions=new Map()
  let closed=false
  const allowed=(user,id)=>user?.role==='admin' || (user?.role==='operator' && grants.has(id))
  const write=(user,id,action,result)=>audit.record(user.name,action,id,result,{role:user.role})
  const eligible=s=>s?.screen && overlay(s.screen.self) && overlay(s.screen.peer) && s.screen.peer!==s.screen.self
  async function end(item,why,notify=true) {
    if (sessions.get(item.source.id)!==item) return
    sessions.delete(item.source.id)
    if (notify) await item.source.exchange({op:'screen',action:'stop',id:item.id}).catch(()=>{})
    await write(item.user,item.source.id,'screen-stop',why).catch(()=>{})
  }
  async function sweep() {
    for (const item of sessions.values()) {
      if (item.expires<=now() || item.last+13000<now() || !await item.valid()) void end(item,'expired')
    }
  }
  const timer=setInterval(()=>void sweep().catch(()=>{}),2000)
  timer.unref()

  async function use(data,user,valid) {
    const {action,id}=data
    const admin=user.role==='admin'
    if (closed || !await valid() || !['admin','operator'].includes(user.role)) throw Error()
    if (action==='info') return Promise.all(sources.map(async(s,i)=>{
      const paired=!!eligible(s)
      const ready=!!devices[i].get().screenReady
      const online=paired && await check(s.screen.self,s.screen.peer)
      return {id:s.id,paired,online,ready,allowed:allowed(user,s.id),operators:grants.has(s.id),busy:sessions.has(s.id)}
    }))
    const index=sources.findIndex(s=>s.id===id)
    const source=sources[index]
    if (!eligible(source)) throw Error()
    let item=sessions.get(id)
    if (action==='operators' && admin && typeof data.allow==='boolean') {
      await write(user,id,'screen-access',data.allow?'granted':'revoked')
      if (!await valid() || closed) throw Error()
      if (data.allow) grants.add(id)
      else {
        grants.delete(id)
        item=sessions.get(id)
        if (item?.user.role==='operator') await end(item,'revoked')
      }
      return {state:'updated'}
    }
    if (action==='revoke' && admin && item) {
      await write(user,id,'screen-revoke','ok')
      await end(item,'revoked')
      return {state:'closed'}
    }
    if (!allowed(user,id)) {
      await write(user,id,'screen-request','denied')
      throw Error()
    }
    const opening=action==='start'
    if (opening) {
      if (item || sessions.size>=4) return {state:'busy'}
      if (!devices[index].get().screenReady) return {state:'absent'}
      const offer=scopedSDP(data.offer,'recvonly',source.screen.self)
      item={source,user,id:randomBytes(24).toString('hex'),offer,token:user.token,expires:now()+90000,last:now(),
        valid:async()=>!closed && allowed(user,id) && await valid()}
      sessions.set(id,item)
    } else if (!item || item.token!==user.token || item.id!==data.session) throw Error()
    if (action==='stop') {await end(item,'stopped');return {state:'closed'}}
    if (!opening && action!=='poll' || item.busy) throw Error()
    item.busy=true
    const current=async()=>await item.valid() && sessions.get(id)===item && now()<item.expires
    try {
      if (opening) await write(user,id,'screen-request','started')
      if (!await check(source.screen.self,source.screen.peer) || !await current()) {
        await end(item,'network')
        return {state:'network'}
      }
      item.last=now()
      const response=await source.exchange({op:'screen',action,id:item.id,detail:data.detail===true,...(opening?{offer:item.offer,name:user.name}:{})})
      if (!await current()) throw Error()
      const {state}=response
      if (!['pending','sharing'].includes(state)) {
        const reason=['network','busy','absent','denied'].includes(state)?state:'closed'
        await end(item,reason,false)
        return {state:reason}
      }
      const result={state,session:item.id}
      if (state==='sharing' && !item.live) {
        result.answer=scopedSDP(response.answer,'sendonly',source.screen.peer)
        await write(user,id,'screen-approved','ok')
        if (!await current()) throw Error()
        item.live=true
        item.expires=now()+600000
      }
      result.remaining=Math.min(item.expires-now(),Number.isInteger(response.remaining)?response.remaining:0)
      return result
    } catch {
      await end(item,'failed')
      throw Error('Screen unavailable')
    } finally {item.busy=false}
  }
  return {use,sweep,async close(){
    closed=true
    clearInterval(timer)
    await Promise.all([...sessions.values()].map(s=>end(s,'closed')))
  }}
}
