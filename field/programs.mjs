import { diagnostics,safeVitals } from './diagnostics.mjs'
import { approvals, recovery } from './restart.mjs'
import { uptime,safeEvents } from './uptime.mjs'
import { basename } from 'node:path'
// Opt-in checks of named Windows processes. No command lines, paths or PIDs leave the PC.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, rename, unlink } from 'node:fs/promises'

export const isService=n=>typeof n==='string' && /^svc:[\p{L}\p{N}_][\p{L}\p{N}_. ()+$-]{0,79}$/u.test(n)
export function names(list) {
  if (!Array.isArray(list) || list.length>8 || list.some(n=>typeof n!=='string' ||
      !isService(n) && !/^[\p{L}\p{N}_][\p{L}\p{N}_. ()+-]{0,59}\.exe$/iu.test(n)) ||
      new Set(list.map(n=>n.toLowerCase())).size!==list.length) throw Error('Invalid watch list')
  return list
}

const script = String.raw`
$ErrorActionPreference='Stop'
$data=foreach ($check in (ConvertFrom-Json -InputObject $env:SHARES_WATCH_LIST)) {
  $name=$check.name
  if ($name.StartsWith('svc:')) {
    $service=$null
    try {
      $service=Get-Service -Name $name.Substring(4) -ErrorAction Stop
      if ($service.Name -ine $name.Substring(4)) {throw 'No exact match'}
      $state=switch ([int]$service.Status) { 4 {'running'} 1 {'stopped'} 7 {'paused'} default {'pending'} }
      @{count=([int]($state -eq 'running'));mib=0;service=$state}
    } catch {
      if ($_.FullyQualifiedErrorId -like 'NoServiceFoundForGivenName*') { @{count=-1;service='missing'} }
      else { @{count=-1;service='unknown'} }
    }
    continue
  }
  $items=@()
  try {
    $items=@([Diagnostics.Process]::GetProcessesByName([IO.Path]::GetFileNameWithoutExtension($name)))
    $work=0.0
    $ids=@()
    $procId=$null
    $started=$null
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
      try {
        $procId=$item.Id
        $started=$item.StartTime.Ticks.ToString()
        $work+=$item.TotalProcessorTime.TotalMilliseconds
        $ids+=("$procId-"+$started)
      } catch { $started=$null }
      if ($item.MainWindowHandle -ne [IntPtr]::Zero) {
        $window=$true
        if (!$hung -and !$item.Responding) {$hung=$true}
      }
      if ($check.path) {
        try {if ($item.MainModule.FileName -ieq $check.path) {$match=$true}} catch {}
      }
    }
    @{count=$count; mib=[math]::Round($bytes/1MB); window=$window; hung=$hung; match=$match;
      pid=$procId;started=$started;cores=[Environment]::ProcessorCount;work=$work;
      stamp=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();
      identity=$(if ($ids.Count -eq $count) {($ids | Sort-Object) -join ','})}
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

// Only a signed-in local administrator can open the picker. Return names only.
export async function catalog() {
  if (process.platform!=='win32') throw Error('Windows required')
  const file=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const cmd=[
    "$ErrorActionPreference='Stop'",
    "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)",
    "$apps=@(Get-Process | Where-Object {$_.Id -ne $PID} | ForEach-Object {$_.ProcessName+'.exe'})",
    "$services=@(Get-Service | ForEach-Object {'svc:'+$_.Name})",
    "ConvertTo-Json -InputObject @(($apps+$services) | Sort-Object -Unique) -Compress"
  ].join(';')
  const {stdout}=await promisify(execFile)(file,['-NoLogo','-NoProfile','-NonInteractive','-Command',cmd],{
    windowsHide:true,timeout:9000,maxBuffer:512*1024,
    env:{SystemRoot:process.env.SystemRoot, TEMP:process.env.TEMP, USERPROFILE:process.env.USERPROFILE}
  })
  return JSON.parse(stdout).filter(name=>{try {names([name]);return true} catch {return false}}).slice(0,4096)
}

const valid=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max
export function publicRows(rows) {
  try {
    if (!Array.isArray(rows) || rows.length>8) return []
    names(rows.map(r=>r.name))
    return rows.map(({name,count,mib,history,checkedAt,window,hung,restart,stats,storage,periods,timeline,service,policy,vitals})=>{
      if (!valid(checkedAt,8640000000000000) || typeof history!=='string' || !/^[01h?]{0,30}$/.test(history) ||
          !(count===null && mib===null || valid(count,1000000) && valid(mib,1e9)) ||
          (history ? !history.endsWith(count===null?'?':count?hung?'h':'1':'0') : count!==null)) throw Error('Invalid observation')
      const row={name,count,mib,history,checkedAt}
      if (window!==undefined || hung!==undefined) {
        if (typeof window!=='boolean' || typeof hung!=='boolean' || hung && (!window || !count)) throw Error()
        Object.assign(row,{window,hung})
      }
      if (['off','waiting','armed','launched','held','retry','cooldown','mismatch'].includes(restart)) row.restart=restart
      if (stats && [stats.up,stats.down,stats.unknown].every(v=>valid(v,1e7))) {
        row.stats={up:stats.up,down:stats.down,unknown:stats.unknown}
        row.storage=storage==='disk'?'disk':'memory'
      }
      if (Array.isArray(periods) && periods.length===3 && periods.every(x=>
          x && [x.up,x.down,x.unknown].every(n=>valid(n,1e7)))) {
        row.periods=periods.map(({up,down,unknown})=>({up,down,unknown}))
      }
      if (timeline) row.timeline=safeEvents(timeline)
      if (isService(name)) row.service=['running','paused','stopped','pending','missing'].includes(service)?service:'unknown'
      if (!isService(name) && valid(policy?.misses,6) && policy.misses>=2 && valid(policy.cooldown,60) && policy.cooldown>0)
        row.policy={misses:policy.misses,cooldown:policy.cooldown}
      if (row.policy && valid(policy.attempts,3) && policy.attempts>0) row.policy.attempts=policy.attempts
      if (!isService(name) && safeVitals(vitals)) row.vitals=safeVitals(vitals)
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
  const diag=diagnostics(file,process.platform==='win32' && probe===sample)
  const snapshot=()=>list.map(name=>readings.has(name)?{...readings.get(name),storage:stats.storage()}:
    {name,count:null,mib:null,history:'',checkedAt:0})
  const rules=async()=>process.platform==='win32' && probe===sample?approvals(file).catch(()=>[]):[]
  const find=(rules,name)=>rules.find(r=>basename(r.path).toLowerCase()===name.toLowerCase())
  async function inspect(current) {
    const allowed=await rules()
    const policies=current.map(name=>isService(name)?undefined:find(allowed,name))
    let rows
    try { rows=await probe(current,policies) } catch { rows=[] }
    const checkedAt=Date.now()
    const active=()=>!closed && current===list
    for (const [i,name] of current.entries()) {
      if (!active()) return
      const r=rows?.[i],rule=policies[i]
      const service=isService(name)?r?.service??"unknown":undefined
      const ok=service!=='pending' && valid(r?.count,1000000) && valid(r.mib,1e9)
      const window=!!(ok && r.count && r.window)
      const hung=window && r.hung===true
      const value=!ok?'?':!r.count?'0':hung?'h':'1'
      const history=((readings.get(name)?.history??'')+value).slice(-30)
      const restart=await recover(name,rule,ok?r:null,checkedAt,async()=>{
        if (!active() || updating) return false
        const [last]=await sample([name])
        const permission=find(await rules(),name)
        return last?.count===0 && permission?.sha256===rule.sha256 && permission?.path===rule.path &&
          permission.misses===rule.misses && permission.cooldown===rule.cooldown && permission.attempts===rule.attempts && active() && !updating
      })
      if (!active()) return
      const kind=service??({'0':'stopped','1':'running',h:'hung','?':'unknown'})[value]
      const daily=stats.add(name,value,checkedAt)
      const vitals=service?undefined:await diag.observe(name,ok?r:null,checkedAt,restart,active)
      if (!active()) return
      const timeline=stats.transition(name,checkedAt,kind,restart,vitals?.pressure)
      const policy=rule?{misses:rule.misses??2,cooldown:rule.cooldown??10,attempts:rule.attempts??1}:undefined
      readings.set(name,{name,count:ok?r.count:null,mib:ok?r.mib:null,history,checkedAt,window,hung,restart,
        stats:daily,periods:stats.report(name,checkedAt),timeline,service,policy,vitals})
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
      diag.forget(name)
      stats.remove(name)
      await stats.flush(true)
      onSample(snapshot())
      if (pending) pending.then(tick)
      else tick()
    } finally { updating=false; await unlink(temp).catch(()=>{}) }
  }
  return {snapshot,change,tick,async close(){closed=true;clearInterval(timer);await pending;await diag.drain();await stats.flush(true)}}
}
