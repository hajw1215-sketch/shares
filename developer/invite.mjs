// Pre-authorize a paired device locally. No network endpoint accepts key material.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { invitationQR } from './qr.mjs'
import { invite,home } from './registry.mjs'

try {
  const args = process.argv.slice(2)
  const graphical = args[0]==='--window'
  if (graphical) args.shift()
  const create = args[0]==='--new'
  if (create) args.shift()
  const input = args.shift()
  const vpn = create && args[0]==='--vpn-center'
  const center = vpn ? args.splice(0,2)[1] : null
  if (vpn && !center) throw Error()
  if (!input || input.startsWith('--') || args.some(a=>!['--updates','--recover'].includes(a))) throw Error()
  const pair = create ? join(homedir(),'shares-pair-'+randomUUID()) : input
  if (create) {
    const tool = fileURLToPath(new URL('../tools/pair.py',import.meta.url))
    const result = spawnSync(process.platform==='win32' ? 'python':'python3',
      [tool,'--address',input,'--out',pair,...(center ? ['--vpn-center',center]:[])],{stdio:'inherit'})
    if (result.status!==0) throw Error()
    console.log('Private pair folder:',pair)
  }
  const result = await invite(home,pair,{updates:args.includes('--updates'),recover:args.includes('--recover')})
  const qr = invitationQR(result)
  if (graphical) console.log([result.id,result.code,qr.createDataURL(6).split(',')[1]].join('|'))
  else {
    console.log(qr.createASCII(1,4))
    console.log('Device',result.id,'· one-time enrollment code (15 minutes):',result.code)
  }
} catch {
  console.error('Check the pair. Usage: npm run invite -- <pair-root> [--updates] [--recover] or use --new <field-ip> [--vpn-center <center-ip>] instead of the pair root.')
  process.exitCode=1
}
