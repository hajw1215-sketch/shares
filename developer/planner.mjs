// A single center owns its plan file. A committed dispatch is never retried.
import { readFile,writeFile,rename,unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { runBatch } from './audit.mjs'

const siteOK = s=>typeof s==='string' && /^[\p{L}\p{N} ._-]{1,36}$/u.test(s) && s.trim()===s
const windowMs = 300000
const pending = job=>job.state==='pending' || job.state==='running'

export async function planner({dir,sources,devices,access,audit,busy,performer,closing,now=Date.now}) {
  const path=join(dir,'schedules.json')
  let data={assignments:{},jobs:[]}, tail=Promise.resolve()
  function enqueue(fn) {
    const next=tail.then(fn)
    tail=next.catch(()=>{})
    return next
  }
  async function commit(next) {
    const tmp=path+'.'+randomUUID()+'.tmp'
    try {
      await writeFile(tmp,JSON.stringify(next),{flag:'wx',mode:0o600,flush:true})
      await rename(tmp,path)
      data=next
    } finally { await unlink(tmp).catch(()=>{}) }
  }
  try { data=JSON.parse(await readFile(path,'utf8')) }
  catch (err) { if (err.code!=='ENOENT') throw err }
  if (!data.assignments || !Array.isArray(data.jobs) || data.jobs.length>100) throw Error('Invalid schedule file')
  for (const s of sources) {
    const assignment=data.assignments[s.id]
    if (assignment?.pin===s.pin && siteOK(assignment.site)) s.site=assignment.site
  }
  if (data.jobs.some(j=>j.state==='running')) {
    for (const j of data.jobs) if (j.state==='running') {
      j.state='unconfirmed'
      await audit.record(j.actor,'schedule',j.site,j.state,{batch:j.id})
    }
    await commit(data)
  }
  const source=id=>sources.find(s=>s.id===id)
  function list() {
    return data.jobs.map(({id,actor,at,site,state,items,results})=>({
      id,actor,at,site,state,results,items:items.map(({id,target,digest})=>({id,target,digest}))
    }))
  }
  function change(actor,request,authorized) {
    return enqueue(async()=>{
      const {action,site,ids,items,at}=request
      const owner=access.adminId(actor)
      if (!owner || !await authorized()) throw Error()
      const next=structuredClone(data)
      let target=site, batch=randomUUID()
      if (action==='cancel') {
        const job=next.jobs.find(j=>j.id===request.id && j.state==='pending')
        if (!job) throw Error()
        job.state='cancelled'
        target=job.site
        batch=job.id
      } else if (!siteOK(site)) throw Error()
      else if (action==='move') {
        if (!Array.isArray(ids) || !ids.length || ids.length>12 || new Set(ids).size!==ids.length) throw Error()
        for (const id of ids) {
          const s=source(id)
          if (!s || busy.has(id)) throw Error()
          next.assignments[id]={site,pin:s.pin}
        }
      } else if (action==='schedule') {
        if (!Number.isSafeInteger(at) || at<=now() || at>now()+30*86400000 ||
            !Array.isArray(items) || !items.length || items.length>12 ||
            new Set(items.map(x=>x.id)).size!==items.length) throw Error()
        const frozen=items.map(({id,from,previous,target,digest})=>{
          const s=source(id)
          if (!s?.deploy || site!==s.site || s.update.revision!==target || s.update.digest!==digest) throw Error()
          const d=devices[sources.indexOf(s)].get()
          if (!['online','idle'].includes(d.state) || d.active!==from || d.digest!==previous ||
              (target===from && previous===digest)) throw Error()
          return {id,from,previous,target,digest,pin:s.pin}
        })
        if (next.jobs.length>=100) {
          const i=next.jobs.findLastIndex(j=>!pending(j))
          if (i<0) throw Error()
          next.jobs.splice(i,1)
        }
        next.jobs.unshift({id:batch,site,at,actor,owner,items:frozen,state:'pending'})
      } else throw Error()
      await audit.record(actor,action,target,'started',{batch})
      if (!await authorized()) throw Error()
      await commit(next)
      if (action==='move') for (const id of ids) source(id).site=site
      await audit.record(actor,action,target,'ok',{batch})
      return list()
    })
  }
  async function dispatch() {
    // Serialize moves, cancellation and dispatch. Manual operations share the per-device lock.
    const due=data.jobs.filter(j=>j.state==='pending' && j.at<=now()).sort((a,b)=>a.at-b.at)
    for (const job of due) {
      if (closing()) return
      const next=structuredClone(data)
      const row=next.jobs.find(j=>j.id===job.id)
      const {id:batch,actor,site,owner}=row
      const authorized=async()=>!closing() && await access.current() && !!owner &&
        access.adminId(actor)===owner && now()>=row.at && now()-row.at<=windowMs
      row.state=now()-row.at>windowMs ? 'expired' : await authorized() ? 'running' : 'denied'
      await commit(next)
      await audit.record(actor,'schedule',site,row.state,{batch})
      if (row.state!=='running') continue
      const perform=performer({action:'deploy',actor,batch,authorized})
      const results=await runBatch(row.items,async item=>{
        const s=source(item.id)
        if (s && s.pin===item.pin && s.site===site) return perform(item)
        await audit.record(actor,'deploy',item.id,'stale',{batch})
        return 'stale'
      })
      const state=results.every(r=>r.result==='verified') ? 'verified':'review'
      await commit({...data,jobs:data.jobs.map(j=>j.id===batch ? {...j,state,results}:j)})
      await audit.record(actor,'schedule',site,state,{batch})
    }
  }
  let ticking=false
  async function tick() {
    if (ticking || !data.jobs.some(j=>j.state==='pending' && j.at<=now())) return
    ticking=true
    try { await enqueue(dispatch) } finally { ticking=false }
  }
  return {list,change,tick,drain:()=>tail}
}
