// Host-wide counters. Return percentages only, never paths or process names.
import { cpus, freemem, totalmem } from 'node:os'
import { statfs } from 'node:fs/promises'

export function used(total,free) {
  return Number.isFinite(total) && total>0 && Number.isFinite(free) && free>=0 && free<=total
    ? Math.round((total-free)*1000/total)/10 : null
}

export function sampler() {
  let previous, cpu=null, disk=null, updated=0, nextDisk=0, checking=false
  return ()=>{
    const now = Date.now()
    if (now-updated>=500) {
      const cores = cpus()
      const idle = cores.reduce((sum,c)=>sum+c.times.idle,0)
      const total = cores.reduce((sum,c)=>sum+Object.values(c.times).reduce((a,b)=>a+b,0),0)
      cpu = previous && previous.count===cores.length ? used(total-previous.total,idle-previous.idle) : null
      previous = {total,idle,count:cores.length}
      updated = now
    }
    // Slow storage must not hold up a health check or the worker queue.
    if (!checking && now>=nextDisk) {
      nextDisk = now+10000
      checking = true
      statfs(new URL('.',import.meta.url)).then(stat=>{ disk=used(stat.blocks,stat.bfree) },
        ()=>{ disk=null }).finally(()=>{ checking=false })
    }
    return {cpu,memory:used(totalmem(),freemem()),disk:now>nextDisk+5000 ? null : disk}
  }
}
