// One serialized, bounded journal per management server.
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'

export async function journal(dir) {
  const path = join(dir,'audit.json')
  let rows = []
  try {
    rows = JSON.parse(await readFile(path,'utf8'))
    if (!Array.isArray(rows) || rows.length>1000) throw Error('Invalid audit log')
  } catch (err) { if (err.code!=='ENOENT') throw err }
  let queue = Promise.resolve()
  const record = (actor,action,target,result,detail={})=>{
    const entry = {at:Date.now(),actor,action,target,result}
    for (const key of ['batch','role','revision','digest'])
      if (detail[key]) entry[key]=detail[key]
    const next = queue.then(async ()=>{
      const data = [entry,...rows.slice(0,999)]
      const temp = path+'.'+randomUUID()+'.tmp'
      try {
        await writeFile(temp,JSON.stringify(data),{flag:'wx',mode:0o600,flush:true})
        await rename(temp,path)
        rows=data
      } finally { await unlink(temp).catch(()=>{}) }
    })
    queue=next.catch(()=>{})
    return next
  }
  return {record,list:async()=>{await queue;return rows.slice()},drain:()=>queue}
}

export async function runBatch(items,task) {
  if (!Array.isArray(items) || items.length<1 || items.length>12 ||
      items.some(r=>typeof r?.id!=='string' || !/^[a-f0-9]{8}$/.test(r.id)) ||
      new Set(items.map(r=>r.id)).size!==items.length) throw Error('Invalid selection')
  const results = []
  let cursor = 0
  async function worker() {
    while (cursor<items.length) {
      const i = cursor++
      const item = items[i]
      let result
      try { result = await task(item) } catch { result='unconfirmed' }
      results[i] = {id:item.id,result}
    }
  }
  await Promise.all(Array.from({length:Math.min(3,items.length)},worker))
  return results
}
