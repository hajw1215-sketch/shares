// Restart approval belongs to the local Windows user and a single watch file.
// A field bundle, dashboard request or name by itself never grants approval.
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { mkdir, realpath, readFile, writeFile, rename, unlink, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const same=(a,b)=>typeof a==='string' && a.toLowerCase()===b.toLowerCase()
const policyPath=file=>join(homedir(),'.shares','approvals',createHash('sha256').update(resolve(file).toLowerCase()).digest('hex')+'.json')
async function digest(path) {
  const hash=createHash('sha256')
  for await (const block of createReadStream(path)) hash.update(block)
  return hash.digest('hex')
}
async function local(path) {
  if (process.platform!=='win32' || !/^[a-z]:\\[^:"]+\.exe$/i.test(path) ||
      !same(await realpath(path),path) || !(await stat(path)).isFile()) throw Error('Select a local executable')
  return path
}
export async function approvals(file) {
  try {
    const rows=JSON.parse(await readFile(policyPath(file),'utf8'))
    if (!Array.isArray(rows) || rows.length>8 || rows.some(r=>typeof r?.path!=='string' ||
        !/^[a-f0-9]{64}$/.test(r.sha256) || !limits(r.misses,r.cooldown,r.attempts))) throw Error()
    return rows
  } catch (e) { if (e.code==='ENOENT') return [];throw Error('Check local restart permissions') }
}
export function limits(misses=2,cooldown=10,attempts=1) {
  if (!Number.isInteger(attempts) || attempts<1 || attempts>3) throw Error('Invalid attempt limit')
  if (!Number.isInteger(misses) || misses<2 || misses>6 || !Number.isInteger(cooldown) || cooldown<1 || cooldown>60)
    throw Error('Invalid restart limits')
  return {misses,cooldown,attempts}
}
export async function permission(file,path,action,misses,cooldown,attempts) {
  const name=basename(path)
  const rows=(await approvals(file)).filter(r=>!same(name,basename(r.path)))
  if (action==='approve') {
    const config=JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''))
    if (rows.length>=8 || !config.programs.some(n=>same(n,name))) throw Error()
    rows.push({...limits(misses,cooldown,attempts),path:await local(path),sha256:await digest(path)})
  } else if (action!=='revoke') throw Error()
  const target=policyPath(file), temp=target+'.'+randomUUID()
  await mkdir(dirname(target),{recursive:true,mode:0o700})
  try {
    await writeFile(temp,JSON.stringify(rows),{flag:'wx',mode:0o600,flush:true})
    await rename(temp,target)
  } finally { await unlink(temp).catch(()=>{}) }
}

export async function launch(rule,enabled) {
  const path=await local(rule.path)
  if (!await enabled() || await digest(path)!==rule.sha256) throw Error('Approval changed')
  const env={}
  for (const k of ['SystemRoot','windir','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles',
    'ProgramFiles(x86)','ProgramData','USERNAME','HOMEDRIVE','HOMEPATH','PUBLIC','SystemDrive'])
    if (process.env[k]) env[k]=process.env[k]
  const child=spawn(path,[],{cwd:dirname(path),env,stdio:'ignore',shell:false})
  await once(child,'spawn')
  child.unref()
}

// Never terminate hung apps. Require a previously observed, matching local
// executable, consecutive confirmed absences and a final check before every launch.
export function recovery(start=launch) {
  const states=new Map()
  return async (name,rule,observation,now,enabled)=>{
    if (!rule) { states.delete(name); return 'off' }
    const {misses,cooldown,attempts}=limits(rule.misses,rule.cooldown,rule.attempts)
    let state=states.get(name)
    if (!state || state.rule!==rule.sha256 || state.path!==rule.path || state.misses!==misses || state.cooldown!==cooldown || state.attempts!==attempts) {
      state={misses,cooldown,attempts,used:0,rule:rule.sha256,path:rule.path,armed:false,missing:0,next:0,status:'waiting'}
      states.set(name,state)
    }
    if (observation?.count>0) {
      state.missing=0
      state.armed=observation.match===true
      state.used=0
      state.status=!state.armed?'mismatch':now<state.next?'cooldown':'armed'
    } else if (observation?.count!==0) state.missing=0
    else if (state.status==='launched') {
      state.status=state.used<attempts?'retry':'held'
      state.missing=1
    } else if (state.status==='retry' ? ++state.missing>=misses && now>=state.next : state.armed && ++state.missing>=misses) {
      state.armed=false
      if (now<state.next) return state.status='held'
      state.next=now+60000*cooldown
      try {
        state.used++
        await start(rule,enabled)
        state.status='launched'
      } catch { state.status='held' }
    }
    return state.status
  }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const [action,target,path,misses='2',cooldown='10',attempts='1']=process.argv.slice(2)
    const file=target==='center'?join(homedir(),'.shares','center','programs.json'):
      basename(target)==='field.env'?join(dirname(resolve(target)),'shares-programs.json'):null
    if (!file || !path) throw Error()
    await permission(file,path,action,Number(misses),Number(cooldown),Number(attempts))
    console.log('Local restart permission updated.')
  } catch {
    console.error('Choose approve or revoke, center or a field.env path, and a full local .exe path. Add the program to monitoring first.')
    process.exitCode=1
  }
}
