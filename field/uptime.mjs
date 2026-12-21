import { readFile,writeFile,rename,unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

const signals=['cpu','memory','both','normal']
export const causes=['running','stopped','hung','unknown','paused','pending','missing','launched','held','mismatch','recovered','verified','retry',...signals]
const count=n=>Number.isSafeInteger(n) && n>=0
export const safeEvents=rows=>Array.isArray(rows) && rows.length<=12 &&
  rows.every(r=>Array.isArray(r) && r.length===2 && count(r[0]) && r[0]<8640000000000000 && causes.includes(r[1]))
  ? rows.map(([at,kind])=>[at,kind]):[]

// Minute buckets allow exact rolling windows without logging a sample per poll.
// Load the v1.2 pair format as a prefix of the new record.
export async function uptime(file,names) {
  const entries=new Map(),events=new Map()
  let storage='disk',dirty=false,lastFlush=0
  try {
    const data=JSON.parse(await readFile(file,'utf8'))
    if (!Array.isArray(data) || data.length>8) throw Error()
    for (const [name,minutes,log] of data) {
      if (!names.includes(name)) continue
      if (!Array.isArray(minutes) || minutes.length>43200 || minutes.some((row,i)=>
          !Array.isArray(row) || row.length!==4 || !row.every(count) || i && row[0]<=minutes[i-1][0])) throw Error()
      entries.set(name,minutes)
      events.set(name,safeEvents(log))
    }
  } catch (e) { if (e.code!=='ENOENT') storage='memory' }
  function report(name,at) {
    const now=Math.floor(at/60000)
    const windows=[1,7,30].map(()=>({up:0,down:0,unknown:0}))
    for (const [minute,up,down,unknown] of entries.get(name)??[]) {
      if (minute>now || minute<=now-43200) continue
      for (let index=minute>now-1440?0:minute>now-10080?1:2;index<3;index++) {
        const target=windows[index]
        target.up+=up
        target.down+=down
        target.unknown+=unknown
      }
    }
    return windows
  }
  function add(name,value,at) {
    const now=Math.floor(at/60000)
    const rows=entries.get(name)??[]
    while (rows.length && rows.at(-1)[0]>now) rows.pop()
    while (rows.length && rows[0][0]<=now-43200) rows.shift()
    if (rows.at(-1)?.[0]!==now) rows.push([now,0,0,0])
    rows.at(-1)[value==='1'?1:value==='?'?3:2]++
    entries.set(name,rows)
    dirty=true
    return report(name,at)[0]
  }
  function transition(name,at,kind,restart,pressure) {
    const log=events.get(name)??[]
    const last=log.find(([,k])=>!signals.includes(k))?.[1]
    if (kind==='running' && last==='launched' && restart==='cooldown') kind='verified'
    else if (kind==='running' && last && !['running','recovered','verified','mismatch'].includes(last)) kind='recovered'
    const prior=log.find(([,k])=>!['launched','held','mismatch','retry',...signals].includes(k))?.[1]
    if (!(kind==='running' && ['verified','recovered'].includes(prior)) && prior!==kind) log.unshift([at,kind])
    if (['launched','held','mismatch','retry'].includes(restart) && last!==restart && kind!=='unknown') log.unshift([at,restart])
    const priorSignal=log.find(([,k])=>signals.includes(k))?.[1]
    if (pressure && priorSignal!==pressure) log.unshift([at,pressure])
    if (!pressure && priorSignal && priorSignal!=='normal' && ['running','verified','recovered'].includes(kind))
      log.unshift([at,'normal'])
    const recent=log.slice(0,12)
    events.set(name,recent)
    return recent
  }
  let queue=Promise.resolve()
  function flush(force=false) {
    if (!dirty || storage!=='disk' || !force && Date.now()-lastFlush<60000) return queue
    const data=JSON.stringify([...entries].map(([name,rows])=>[name,rows,events.get(name)??[]]))
    dirty=false
    lastFlush=Date.now()
    queue=queue.then(async()=>{
      if (storage!=='disk') return
      const temp=file+'.'+randomUUID()+'.tmp'
      try {
        await writeFile(temp,data,{flag:'wx',mode:0o600})
        await rename(temp,file)
      } catch {storage='memory'}
      finally {await unlink(temp).catch(()=>{})}
    })
    return queue
  }
  return {add,report,transition,flush,storage:()=>storage,remove(name){events.delete(name);if (entries.delete(name)) dirty=true}}
}
