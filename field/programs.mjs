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
$data=foreach ($name in (ConvertFrom-Json -InputObject $env:SHARES_WATCH_LIST)) {
  $items=@()
  try {
    $items=@([Diagnostics.Process]::GetProcessesByName([IO.Path]::GetFileNameWithoutExtension($name)))
    $bytes=0L
    $count=0
    foreach ($item in $items) {
      if ($item.Id -eq $PID) {continue}
      $count++
      if ($item.ProcessName+'.exe' -ine $name) {throw 'Uncertain name'}
      $bytes+=$item.WorkingSet64
    }
    @{count=$count; mib=[math]::Round($bytes/1MB)}
  } catch { @{count=-1} }
  finally { foreach ($item in $items) {$item.Dispose()} }
}
ConvertTo-Json -InputObject @($data) -Compress
`

export async function sample(list) {
  names(list)
  if (!list.length) return []
  if (process.platform!=='win32') throw Error('Windows required')
  const file=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const {stdout}=await promisify(execFile)(file,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
    windowsHide:true, timeout:6000, maxBuffer:65536,
    env:{SystemRoot:process.env.SystemRoot, TEMP:process.env.TEMP,USERPROFILE:process.env.USERPROFILE,
      SHARES_WATCH_LIST:JSON.stringify(list)}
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
    return rows.map(({name,count,mib,history,checkedAt})=>{
      if (!valid(checkedAt,8640000000000000) || typeof history!=='string' || !/^[01?]{0,30}$/.test(history) ||
          !(count===null && mib===null || valid(count,1000000) && valid(mib,1e9)) ||
          (history ? !history.endsWith(count===null?'?':count?'1':'0') : count!==null)) throw Error('Invalid observation')
      return {name,count,mib,history,checkedAt}
    })
  } catch { return [] }
}

export async function watchPrograms(file, probe=sample) {
  let list=[]
  try { list=names(JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,'')).programs) }
  catch (error) { if (error.code!=='ENOENT') throw Error('Check the programs array in '+file) }
  let readings=new Map(), pending, closed=false, updating=false
  const snapshot=()=>list.map(name=>readings.get(name) ?? {name,count:null,mib:null,history:'',checkedAt:0})
  const tick=()=>{
    if (pending || closed || !list.length) return pending
    const current=list
    pending=Promise.resolve().then(()=>probe(current)).catch(()=>[]).then(rows=>{
      if (closed || current!==list) return
      const checkedAt=Date.now()
      current.forEach((name,i)=>{
        const r=rows?.[i]
        const ok=valid(r?.count,1000000) && valid(r.mib,1e9)
        const history=((readings.get(name)?.history??'')+(!ok?'?':r.count?'1':'0')).slice(-30)
        readings.set(name,{name,count:ok?r.count:null,mib:ok?r.mib:null,history,checkedAt})
      })
    }).finally(()=>{pending=null})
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
      if (pending) pending.then(tick)
      else tick()
    } finally { updating=false; await unlink(temp).catch(()=>{}) }
  }
  return {snapshot,change,tick,async close(){closed=true;clearInterval(timer);await pending}}
}
