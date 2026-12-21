// Private per-watch preferences are created by the local Windows launcher.
// Only numeric observations and fixed labels cross the agent boundary.
import { createHash,randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { open,readFile,realpath,readdir,writeFile,rename,unlink,mkdir,stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename,join,resolve } from 'node:path'

export const pressures=['cpu','memory','both']
export const clues=['oom','denied','network','timeout','disk','crash','unreadable','stale','unclassified']
const hash=value=>createHash('sha256').update(value.toLowerCase()).digest('hex')
export const location=file=>join(homedir(),'.shares','diagnostics',hash(resolve(file)))
const bounded=(n,max)=>Number.isInteger(n) && n>=1 && n<=max
export const defaults={cpu:85,memory:1024}
export function safeVitals(v) {
  if (!v || !bounded(v.cpuLimit,100) || !bounded(v.memoryLimit,1048576)) return
  return {cpu:Number.isInteger(v.cpu) && bounded(v.cpu+1,101)?v.cpu:null,cpuLimit:v.cpuLimit,memoryLimit:v.memoryLimit,
    pressure:pressures.includes(v.pressure)?v.pressure:null,
    clue:clues.includes(v.clue)?v.clue:null,frame:['saved','unavailable','pending'].includes(v.frame)?v.frame:null}
}
export function measure(row,prev,limits=defaults) {
  const {cpu:cpuLimit,memory:memoryLimit}=limits
  const live=row?.count>0
  const elapsed=row?.stamp-prev?.stamp
  let cpu=null
  if (live && elapsed>0 && elapsed<90000 && row.identity && row.identity===prev?.identity &&
      Number.isFinite(row.work) && row.work>=prev.work && row.cores>0) {
    cpu=Math.min(100,Math.round(100*(row.work-prev.work)/(elapsed*row.cores)))
  }
  const same=prev?.cpuLimit===cpuLimit && prev?.memoryLimit===memoryLimit
  const hot=cpu!==null && cpu>=cpuLimit?(same?prev.hot:0)+1:0
  const full=live && row.mib>=memoryLimit?(same?prev.full:0)+1:0
  // An unavailable counter breaks a new streak but cannot clear an existing warning.
  const cpuHigh=hot>=3 || (same && (cpu===null || cpu>=cpuLimit) && row?.count!==0 && prev.cpuHigh)
  const memoryHigh=full>=3 || (same && (!row || live && row.mib>=memoryLimit) && prev.memoryHigh)
  const pressure=cpuHigh?(memoryHigh?'both':'cpu'):memoryHigh?'memory':null
  return {cpu,cpuLimit,memoryLimit,hot,full,cpuHigh,memoryHigh,pressure,stamp:row?.stamp,identity:row?.identity,work:row?.work}
}

const patterns=[
  ['oom',/out\s*of\s*memory|heap limit|cannot allocate memory|메모리 부족/i],
  ['disk',/disk (?:is )?full|no space left|enospc|디스크 공간 부족/i],
  ['denied',/access (?:is )?denied|permission denied|unauthorizedaccess|eacces|액세스가 거부/i],
  ['network',/econn(?:refused|reset)|connection (?:refused|reset)|enotfound|dns failure|연결 거부/i],
  ['timeout',/timed?\s*out|etimedout|시간 초과/i],
  ['crash',/unhandled exception|fatal error|segmentation fault|access violation|처리되지 않은 예외/i]
]
export function classify(text) {
  for (const line of text.split(/\r?\n/).slice(-200).reverse()) {
    const match=patterns.find(([,re])=>re.test(line))
    if (match) return match[0]
  }
  return 'unclassified'
}
const local=p=>typeof p==='string' && /^[a-z]:\\[^:"\r\n]+$/i.test(p)
async function verified(path) {
  if (!local(path) || (await realpath(path)).toLowerCase()!==path.toLowerCase() || !(await stat(path)).isFile()) throw Error()
}
export async function logClue(path,now) {
  try {
    if (!/\.(log|txt)$/i.test(path)) throw Error()
    await verified(path)
    const file=await open(path,'r')
    try {
      const {size,mtimeMs}=await file.stat()
      if (Math.abs(now-mtimeMs)>300000) return 'stale'
      const buffer=Buffer.alloc(Math.min(size,32768))
      const {bytesRead}=await file.read(buffer,0,buffer.length,size-buffer.length)
      return classify(buffer.toString('utf8',0,bytesRead))
    } finally { await file.close() }
  } catch { return 'unreadable' }
}

// PrintWindow may block on a frozen process. Bound the child, never fall back
// to desktop pixels, and encrypt the PNG before it leaves the capture process.
const print=String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing,System.Security
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class View {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out System.Drawing.Rectangle r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
}
'@ -ReferencedAssemblies System.Drawing
$p=Get-Process -Id ([int]$env:SHARES_PID)
if ($p.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId -or
    $p.MainModule.FileName -ine $env:SHARES_EXE -or $p.StartTime.Ticks.ToString() -ne $env:SHARES_START) {throw 'Mismatch'}
$h=$p.MainWindowHandle
$owner=[uint32]0
$r=New-Object Drawing.Rectangle
if ($h -eq [IntPtr]::Zero -or [View]::IsIconic($h) -or ![View]::GetWindowRect($h,[ref]$r)) {throw 'No window'}
$w=$r.Width-$r.X
$height=$r.Height-$r.Y
if ($w -lt 1 -or $height -lt 1 -or $w*$height -gt 10000000) {throw 'Size'}
$bmp=New-Object Drawing.Bitmap($w,$height)
foreach ($flags in @(2,0)) {
$g=[Drawing.Graphics]::FromImage($bmp)
$dc=$g.GetHdc()
try {
  if (![View]::GetWindowThreadProcessId($h,[ref]$owner) -or $owner -ne $p.Id -or
      ![View]::PrintWindow($h,$dc,$flags) -or $p.HasExited -or $p.MainWindowHandle -ne $h) {throw 'Unavailable'}
} finally { $g.ReleaseHdc($dc);$g.Dispose() }
# Some renderers return success with a blank client area.
$base=$bmp.GetPixel([int]($w/2),[int]($height/2)).ToArgb()
$painted=$false
for ($x=10;$x -lt 90 -and !$painted;$x+=3) {
  for ($y=25;$y -lt 90;$y+=3) {
    if ($bmp.GetPixel([int]($w*$x/100),[int]($height*$y/100)).ToArgb() -ne $base) { $painted=$true; break }
  }
}
if ($painted) {break}
}
if (!$painted) {throw 'Blank frame'}
$scale=[Math]::Min(1.0,[Math]::Min(1280.0/$w,900.0/$height))
$out=New-Object Drawing.Bitmap($bmp,[Math]::Max(1,[int]($w*$scale)),[Math]::Max(1,[int]($height*$scale)))
$stream=New-Object IO.MemoryStream
$out.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
if ($stream.Length -gt 4000000) {throw 'Size'}
$protected=[Security.Cryptography.ProtectedData]::Protect($stream.ToArray(),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
[Convert]::ToBase64String($protected)
`
export async function capture(config,row) {
  if (!config.capture || row.count!==1 || !row.window || !row.pid || !row.started) throw Error('No unique window')
  await verified(config.exe)
  const file=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const {stdout}=await promisify(execFile)(file,['-NoLogo','-NoProfile','-NonInteractive','-Command',print],{
    windowsHide:true,timeout:5000,maxBuffer:6000000,
    env:{SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP,USERPROFILE:process.env.USERPROFILE,
      SHARES_PID:String(row.pid),SHARES_EXE:config.exe,SHARES_START:row.started}
  })
  if (!/^[A-Za-z0-9+/]{20,}={0,2}$/.test(stdout.trim())) throw Error('No frame')
  return stdout.trim()
}

export async function archive(folder,entry) {
  await mkdir(folder,{recursive:true,mode:0o700})
  const dest=join(folder,entry.at+'-'+randomUUID()+'.incident')
  const temp=dest+'.tmp'
  try {
    await writeFile(temp,JSON.stringify(entry),{flag:'wx',mode:0o600})
    await rename(temp,dest)
  } finally { await unlink(temp).catch(()=>{}) }
  const files=(await readdir(folder)).filter(n=>/^\d{13}-[a-f0-9-]{36}\.incident$/.test(n)).sort().reverse()
  for (const n of files.slice(20)) await unlink(join(folder,n)).catch(()=>{})
}

export function diagnostics(file,enabled) {
  const folder=location(file)
  const state=new Map(),jobs=new Set()
  let writes=Promise.resolve()
  async function config(name) {
    if (enabled) try {
      const c=JSON.parse((await readFile(join(folder,hash(name)+'.json'),'utf8')).replace(/^\uFEFF/,''))
      if (bounded(c.cpu,100) && bounded(c.memory,1048576) && typeof c.capture==='boolean' &&
          (!c.capture || local(c.exe) && basename(c.exe).toLowerCase()===name.toLowerCase())) return c
    } catch {}
    return defaults
  }
  async function observe(name,row,at,restart,active) {
    const c=await config(name),prior=state.get(name)
    const m=measure(row,prior,c)
    const record=prior?.record??{}
    const issue=!row?prior?.issue:restart==='held'||restart==='retry'?restart:
      !row.count?'stopped':row.hung?'hung':m.pressure
    const changed=issue && issue!==prior?.issue && !!row
    const current={...m,issue,record:changed?{}:record}
    state.set(name,current)
    if (changed && enabled) {
      const event={name,at,issue,cpu:m.cpu,mib:row.mib}
      const evidence=current.record
      if (c.log) evidence.clue=await logClue(c.log,at)
      if (c.capture) evidence.frame=row.window && jobs.size<2?'pending':'unavailable'
      async function save() {
        if (evidence.frame==='pending') {
          try {
            event.image=await capture(c,row)
            evidence.frame='saved'
          } catch { evidence.frame='unavailable' }
        }
        if (!active() || JSON.stringify(await config(name))!==JSON.stringify(c)) return
        writes=writes.then(()=>archive(folder,{...event,...evidence})).catch(()=>{
          evidence.frame='unavailable'
        })
        await writes
      }
      const job=save().catch(()=>{evidence.frame='unavailable'}).finally(()=>jobs.delete(job))
      jobs.add(job)
    }
    return safeVitals({...m,...current.record})
  }
  return {observe,forget:name=>state.delete(name),drain:()=>Promise.allSettled([...jobs])}
}
