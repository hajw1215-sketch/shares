import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { incidentBook, track } from '../docs/fleet.js'

// Only the developer's launch environment can select a destination.
export function webhook(raw) {
  const url = new URL(raw)
  const local = ['127.0.0.1','[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
      || url.username || url.password || url.hash) throw Error('Invalid alert endpoint')
  return async event => {
    const response = await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify(event)})
    await response.body?.cancel()
    if (!response.ok) throw Error('Webhook declined')
  }
}

export async function recorder(source, {directory, notify} = {}) {
  const key = source.pin ?? source.id
  if (!/^[a-z0-9_-]{1,64}$/i.test(key)) throw Error('Invalid history key')
  const path = directory && join(directory, key + '.json')
  let book = incidentBook(), status = path ? 'disk' : 'memory'
  if (path) {
    try {
      await mkdir(directory,{recursive:true,mode:0o700})
      book = incidentBook(JSON.parse(await readFile(path,'utf8')))
    } catch (err) {
      // Never replace unreadable history.
      if (err.code !== 'ENOENT') status = 'error'
    }
  }
  let writes = Promise.resolve(), alerts = Promise.resolve(), queued = 0
  function save() {
    if (status !== 'disk') return
    const data = JSON.stringify(book)
    writes = writes.then(async () => {
      if (status !== 'disk') return
      const tmp = path + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(tmp,data,{flag:'wx',mode:0o600,flush:true})
        await rename(tmp,path)
      } catch {
        status = 'error'
        await unlink(tmp).catch(()=>{})
      }
    })
  }
  function sample(d) {
    const before = JSON.stringify([book.phase,book.quote,book.idle])
    const added = track(book,d,Date.now(),notify ? 'queued' : 'off')
    if (!added.length && before === JSON.stringify([book.phase,book.quote,book.idle])) return
    // Per-device ordering and bounded queues. Slow receivers never block monitoring.
    for (const row of added) {
      if (row.delivery !== 'queued') continue
      if (queued >= 8) { row.delivery = 'failed'; continue }
      queued++
      const {at,kind,change,ms} = row
      alerts = alerts.then(async () => {
        try {
          await notify({device:source.id,at,kind,change,ms})
          row.delivery = 'sent'
        } catch { row.delivery = 'failed' }
        queued--
        save()
      })
    }
    save()
  }
  return {
    sample,
    view:() => ({events:book.events,storage:status,alerts:!!notify}),
    async drain() { await alerts; await writes }
  }
}
