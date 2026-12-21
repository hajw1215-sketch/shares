import { readFile,writeFile,rename,unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

// Per-minute counters for the current minute and the 1,439 before it.
// A missing check is never counted as successful, failed or elapsed downtime.
export async function uptime(file,names) {
  const entries=new Map()
  let storage='disk',dirty=false,lastFlush=0
  try {
    const data=JSON.parse(await readFile(file,'utf8'))
    if (!Array.isArray(data) || data.length>8) throw Error()
    for (const [name,minutes] of data) {
      if (!names.includes(name)) continue
      if (!Array.isArray(minutes) || minutes.length>1440 || minutes.some(row=>
          !Array.isArray(row) || row.length!==4 || !row.every(v=>Number.isSafeInteger(v) && v>=0))) throw Error()
      entries.set(name,minutes)
    }
  } catch (e) { if (e.code!=='ENOENT') storage='memory' }
  function add(name,value,at) {
    const now=Math.floor(at/60000)
    const rows=(entries.get(name)??[]).filter(r=>r[0]>now-1440 && r[0]<=now)
    if (rows.at(-1)?.[0]!==now) rows.push([now,0,0,0])
    rows.at(-1)[value==='1'?1:value==='?'?3:2]++
    entries.set(name,rows)
    dirty=true
    const totals={up:0,down:0,unknown:0}
    for (const [,up,down,unknown] of rows) {
      totals.up+=up
      totals.down+=down
      totals.unknown+=unknown
    }
    return totals
  }
  let queue=Promise.resolve()
  function flush(force=false) {
    if (!dirty || storage!=='disk' || !force && Date.now()-lastFlush<60000) return queue
    const data=JSON.stringify([...entries])
    dirty=false
    lastFlush=Date.now()
    queue=queue.then(async()=>{
      if (storage!=='disk') return
      const temp=file+'.'+randomUUID()+'.tmp'
      try {
        await writeFile(temp,data,{flag:'wx',mode:0o600})
        await rename(temp,file)
      } catch { storage='memory' }
      finally { await unlink(temp).catch(()=>{}) }
    })
    return queue
  }
  return {add,flush,storage:()=>storage,remove(name){if (entries.delete(name)) dirty=true}}
}
