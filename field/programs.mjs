import { approvals, recovery } from './restart.mjs'
import { uptime } from './uptime.mjs'
import { basename } from 'node:path'
// Opt-in checks of named Windows processes. No command lines, paths or PIDs leave the PC.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, rename, unlink } from 'node:fs/promises'

export function names(list) {
  if (!Array.isArray(list) || list.length>8 || list.some(n=>typeof n!=='string' ||
      !/^[\p{L}\p{N}_][\p{L}\p{N}_. ()+-]{0,59}\.exe$/iu.test(n)) ||
      new Set(list.map(n=>n.toLowerCase())).size!==list.length) throw Error('Invalid watch list')
  return list
}

const script = String.raw`
$ErrorActionPreference='Stop'
$data=foreach ($check in (ConvertFrom-Json -InputObject $env:SHARES_WATCH_LIST)) {
  $name=$check.name
  $items=@()
  try {
    $items=@([Diagnostics.Process]::GetProcessesByName([IO.Path]::GetFileNameWithoutExtension($name)))
    $bytes=0L
    $count=0
    $window=$false
    $hung=$false
    $match=$false
    foreach ($item in $items) {
      if ($item.Id -eq $PID) {continue}
      $count++
      if ($item.ProcessName+'.exe' -ine $name) {throw 'Uncertain name'}
      $bytes+=$item.WorkingSet64
      if ($item.MainWindowHandle -ne [IntPtr]::Zero) {
        $window=$true
        if (!$hung -and !$item.Responding) {$hung=$true}
      }
      if ($check.path) {
        try {if ($item.MainModule.FileName -ieq $check.path) {$match=$true}} catch {}
      }
    }
    @{count=$count; mib=[math]::Round($bytes/1MB); window=$window; hung=$hung; match=$match}
  } catch { @{count=-1} }
  finally { foreach ($item in $items) {$item.Dispose()} }
}
ConvertTo-Json -InputObject @($data) -Compress
`

export async function sample(list,rules=[]) {
  names(list)
  if (!list.length) return []
  if (process.platform!=='win32') throw Error('Windows required')
  const file=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  try { return await query(file,list,rules) }
  catch (error) {
    // Multiple frozen windows can exceed the shared probe budget. Isolate
    // them rather than reporting all unrelated programs as unavailable.
    if (!error.killed || list.length===1) throw error
    return Promise.all(list.map((name,i)=>query(file,[name],[rules[i]])
      .then(rows=>rows[0]).catch(()=>null)))
  }
}

async function query(file,list,rules) {
  const {stdout}=await promisify(execFile)(file,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
    windowsHide:true, timeout:8500, maxBuffer:65536,
    env:{SystemRoot:process.env.SystemRoot, TEMP:process.env.TEMP,USERPROFILE:process.env.USERPROFILE,
      SHARES_WATCH_LIST:JSON.stringify(list.map((name,i)=>({name,path:rules[i]?.path})))}
  })
  const rows=JSON.parse(stdout)
  if (!Array.isArray(rows) || rows.length!==list.length) throw Error('Incomplete check')
  return rows
}

const valid=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max
export function publicRows(rows) {
  try {
    if (!Array.isArray(rows) || rows.length>8) return []
    names(rows.map(r=>r.name))
    return rows.map(({name,count,mib,history,checkedAt,window,hung,restart,stats,storage})=>{
      if (!valid(checkedAt,8640000000000000) || typeof history!=='string' || !/^[01h?]{0,30}$/.test(history) ||
          !(count===null && mib===null || valid(count,1000000) && valid(mib,1e9)) ||
          (history ? !history.endsWith(count===null?'?':count?hung?'h':'1':'0') : count!==null)) throw Error('Invalid observation')
      const row={name,count,mib,history,checkedAt}
      if (window!==undefined || hung!==undefined) {
        if (typeof window!=='boolean' || typeof hung!=='boolean' || hung && (!window || !count)) throw Error()
        Object.assign(row,{window,hung})
      }
      if (['off','waiting','armed','launched','held','cooldown','mismatch'].includes(restart)) row.restart=restart
      if (stats && [stats.up,stats.down,stats.unknown].every(v=>valid(v,1e7))) {
        row.stats={up:stats.up,down:stats.down,unknown:stats.unknown}
        row.storage=storage==='disk'?'disk':'memory'
      }
      return row
    })
  } catch { return [] }
}

export async function watchPrograms(file, probe=sample, onSample=()=>{}) {
  let list=[]
  try { list=names(JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,'')).programs) }
  catch (error) { if (error.code!=='ENOENT') throw Error('Check the programs array in '+file) }
  let readings=new Map(), pending, closed=false, updating=false
  const stats=await uptime(file+'.uptime',list)
  const recover=recovery()
  const snapshot=()=>list.map(name=>readings.has(name)?{...readings.get(name),storage:stats.storage()}:
    {name,count:null,mib:null,history:'',checkedAt:0})
  const rules=async()=>process.platform==='win32' && probe===sample?approvals(file).catch(()=>[]):[]
  const find=(rules,name)=>rules.find(r=>basename(r.path).toLowerCase()===name.toLowerCase())
  async function inspect(current) {
    const allowed=await rules()
    const policies=current.map(name=>find(allowed,name))
    let rows
    try { rows=await probe(current,policies) } catch { rows=[] }
    const checkedAt=Date.now()
    const active=()=>!closed && current===list
    for (const [i,name] of current.entries()) {
      if (!active()) return
      const r=rows?.[i],rule=policies[i]
      const ok=valid(r?.count,1000000) && valid(r.mib,1e9)
      const window=!!(ok && r.count && r.window)
      const hung=window && r.hung===true
      const value=!ok?'?':!r.count?'0':hung?'h':'1'
      const history=((readings.get(name)?.history??'')+value).slice(-30)
      const restart=await recover(name,rule,ok?r:null,checkedAt,async()=>{
        if (!active() || updating) return false
        const [last]=await sample([name])
        const permission=find(await rules(),name)
        return last?.count===0 && permission?.sha256===rule.sha256 && permission?.path===rule.path && active() && !updating
      })
      if (!active()) return
      readings.set(name,{name,count:ok?r.count:null,mib:ok?r.mib:null,history,checkedAt,window,hung,restart,
        stats:stats.add(name,value,checkedAt)})
    }
    onSample(snapshot())
    await stats.flush()
  }
  const tick=()=>{
    if (pending || closed || !list.length) return pending
    pending=inspect(list).finally(()=>{pending=null})
    return pending
  }
  const timer=setInterval(tick,10000)
  timer.unref()
  tick()
  async function change({action,name},authorize) {
    if (closed || updating) throw Error('Busy')
    names([name])
    const next=action==='add'?names([...list,name]):list.filter(n=>n!==name)
    if (!['add','remove'].includes(action) || next.length===list.length) throw Error('Invalid action')
    updating=true
    const temp=file+'.'+randomUUID()+'.tmp'
    try {
      await writeFile(temp,JSON.stringify({programs:next}),{flag:'wx',mode:0o600,flush:true})
      if (closed || !await authorize()) throw Error('Expired')
      await rename(temp,file)
      list=next
      readings.delete(name)
      await recover(name,null)
      stats.remove(name)
      await stats.flush(true)
      onSample(snapshot())
      if (pending) pending.then(tick)
      else tick()
    } finally { updating=false; await unlink(temp).catch(()=>{}) }
  }
  return {snapshot,change,tick,async close(){closed=true;clearInterval(timer);await pending;await stats.flush(true)}}
}
