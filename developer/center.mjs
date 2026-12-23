import { trayStop } from '../shared/tray.mjs'
// A single management process serves the shared registry and polls enrolled agents.
import { join,resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { X509Certificate } from 'node:crypto'
import { spawn } from 'node:child_process'
import { home,registry,stage } from './registry.mjs'
import { destinations } from './incidents.mjs'
import { journal } from './audit.mjs'
import { serve } from './dashboard.mjs'

export async function startCenter(dir=home,env=process.env,args=[],port=8740) {
  const flags = [...args]
  const alerts = flags.at(-1)==='--alerts'
  if (alerts) flags.pop()
  const notify = alerts ? destinations(env) : null
  let https
  if (flags.length) {
    if (flags.length!==2 || flags[0]!=='--https') throw Error('Invalid arguments')
    const address = flags[1]
    const cert = await readFile(env.SHARES_CENTER_CERT)
    const key = await readFile(env.SHARES_CENTER_KEY)
    const leaf = new X509Certificate(cert)
    if (!leaf.checkIP(address) || Date.parse(leaf.validTo)<=Date.now() || Date.parse(leaf.validFrom)>Date.now())
      throw Error('Certificate mismatch')
    https = {address,key,cert}
  }
  const center = await registry(dir,await stage(env))
  return serve(center.sources,{center,deskEnv:env,deskPort:port===0?0:Number(env.SHARES_JOIN_PORT||8741),planDir:dir,audit:await journal(dir),accountFile:join(dir,'accounts.json'),
    directory:join(dir,'history'),notify,port,https})
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const app = await startCenter(home,process.env,process.argv.slice(2))
    if (app.setup) console.log('One-time administrator setup code:',app.setup)
    console.log('ShareS management server',app.url)
    if (process.platform==='win32' && process.env.SHARES_OPEN_BROWSER==='1') {
      const browser = spawn(join(process.env.SystemRoot,'explorer.exe'),[app.url],{stdio:'ignore'})
      browser.on('error',()=>console.error('Open the printed URL.'))
      browser.unref()
    }
    const stop = ()=>{ process.off('SIGINT',stop); process.off('SIGTERM',stop); void app.close() }
    process.on('SIGINT',stop)
    process.on('SIGTERM',stop)
    trayStop(stop)
  } catch {
    console.error('Cannot start ShareS center. Check port 8740, registered pairs and build settings. Set up the administrator locally before --https <private-ip>. Check certificate, key and alert settings.')
    process.exitCode=1
  }
}
