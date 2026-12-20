// A single atomic checkpoint for the current and previous signed pricing modules.
import { readFile,writeFile,rename,unlink,stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { verifyRelease } from '../shared/protocol.mjs'
import { isQuoteApp } from '../shared/app.mjs'

export const changes = ['deploy','rollback','restart','automatic','manual','fallback']
export function history(rows) {
  if (!Array.isArray(rows)) return []
  return rows.slice(0,100).filter(r=>r && changes.includes(r.change) && Number.isSafeInteger(r.at) &&
    r.at>0 && r.at<=8640000000000000 && typeof r.revision==='string' &&
    /^[\w.-]{1,64}$/.test(r.revision) && typeof r.digest==='string' && /^[a-f0-9]{64}$/.test(r.digest))
    .map(({change,at,revision,digest})=>({change,at,revision,digest}))
}

export function checkpoint(file,key) {
  let entries=[]
  const decode = packet=>{
    const release=verifyRelease(packet,key)
    if (!isQuoteApp(release.template)) throw Error('Expected a signed pricing module')
    return {...release,digest:packet.digest}
  }
  async function load() {
    let size
    try { size=(await stat(file)).size }
    catch (err) { if (err.code==='ENOENT') return null; throw err }
    if (size>131072) throw Error('Invalid checkpoint size')
    const row=JSON.parse(await readFile(file,'utf8'))
    if (row.schema!==1) throw Error('Unknown checkpoint format')
    const active=decode(row.current)
    const prior=row.previous ? decode(row.previous) : null
    entries=history(row.history)
    return {active,prior,current:row.current,previous:row.previous}
  }
  async function save(current,previous,change) {
    const {revision,digest}=decode(current)
    if (previous) decode(previous)
    const next=[{at:Date.now(),change,revision,digest},...entries.slice(0,99)]
    const tmp=file+'.'+randomUUID()+'.tmp'
    try {
      await writeFile(tmp,JSON.stringify({schema:1,current,previous:previous??null,history:next}),
        {flag:'wx',mode:0o600,flush:true})
      await rename(tmp,file)
      entries=next
    } finally { await unlink(tmp).catch(()=>{}) }
  }
  return {load,save,history:()=>entries.slice()}
}
