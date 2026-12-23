// The host authorizes private pair roots. Browsers can submit a code, never a path or a module.
import { createPrivateKey, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, writeFile, readdir, link, unlink, realpath, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { pairedEnvironment } from './trial.mjs'
import { compileWat, readSmallText, sha256 } from './wat.mjs'
import { signRollback } from '../shared/protocol.mjs'
import { DeveloperAgent } from './agent.mjs'
import { callDevice } from '../shared/network.mjs'

export const home = join(homedir(),'.shares','center')
const label = s=>typeof s==='string' && /^[\p{L}\p{N} ._-]{1,36}$/u.test(s) && s.trim()===s
const pinOK = s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
const load = async path=>JSON.parse(await readSmallText(path,16384))
const consent = row=>typeof row.updates==='boolean' && typeof row.recover==='boolean'

async function save(file,row,replace=false) {
  const tmp = file+'.'+randomUUID()+'.tmp'
  await writeFile(tmp,JSON.stringify(row),{mode:0o600,flag:'wx',flush:true})
  try {
    if (replace) await rename(tmp,file)
    else await link(tmp,file)
  } finally { await unlink(tmp).catch(()=>{}) }
}

export async function invite(dir,pair,{updates=false,recover=false}={},now=Date.now()) {
  const root = await realpath(pair)
  const {env} = await pairedEnvironment(root,'developer',!updates)
  const pin = env.SHARES_DEVICE_FINGERPRINT
  if (!pinOK(pin) || !consent({updates,recover})) throw Error('Invalid pair')
  const code = randomBytes(8).toString('hex')
  await mkdir(dir,{recursive:true,mode:0o700})
  const expires = now+900000
  await save(join(dir,'invite-'+sha256(code)+'.json'),{root,pin,updates,recover,expires})
  return {code,expires,id:pin.slice(0,8)}
}

export async function stage(env={}) {
  const file = env.SHARES_KIOSK_WAT
  const revision = env.SHARES_KIOSK_REVISION
  if (!!file!==!!revision || (revision && !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(revision))) throw Error('Invalid build')
  const source = await readSmallText(file || new URL('../examples/kiosk.repaired.wat',import.meta.url))
  return {...await compileWat(source),revision:revision || 'repaired'}
}

export async function registry(dir,build) {
  await mkdir(dir,{recursive:true,mode:0o700})
  const rowPath = id=>join(dir,'device-'+id+'.json')
  const records = []
  async function connect(row) {
    const {root,name,site,pin,updates,recover} = row
    if (!pinOK(pin) || !label(name) || !label(site) || !consent(row)) throw Error('Invalid registration')
    const id = pin.slice(0,8)
    if (records.length>=12 || records.some(s=>s.id===id || s.name===name)) throw Error('Duplicate or full')
    const {env} = await pairedEnvironment(root,'developer',!updates)
    if (env.SHARES_DEVICE_FINGERPRINT!==pin) throw Error('Re-pair required')
    const exchange = request=>callDevice(request,env)
    const source = {name,site,pin,id,allowRecovery:recover,exchange,routed:!!env.SHARES_CENTER_ADDRESS,
      screen:{self:env.SHARES_CENTER_ADDRESS,peer:env.SHARES_PEER}}
    if (updates) {
      const agent = new DeveloperAgent(exchange,createPrivateKey(await readSmallText(env.SHARES_RELEASE_SIGN_FILE)))
      source.update = {revision:build.revision,digest:build.digest}
      source.attempt = row.attempt
      source.deploy = async (request,actor,device,authorized,action='deploy')=>{
        const live = device.get()
        const rollback = action==='rollback'
        if (rollback && (!live.prior || live.state!=='online')) return false
        const {revision,digest,template} = rollback ? live.prior : build
        if (!['idle','online'].includes(live.state) || (live.state==='online' && !live.digest)
          || request.from!==live.active || request.previous!==live.digest
          || request.target!==revision || request.digest!==digest || (live.digest===digest && live.active===revision)) return false
        const log = async result=>{
          row.attempt = {at:Date.now(),actor,action,revision,digest,result}
          await save(rowPath(id),row,true)
          source.attempt = row.attempt
        }
        await log('unconfirmed')
        if (!await authorized()) return false
        const active = {revision:live.active,digest:live.digest}
        const reply = rollback
          ? await exchange({op:'rollback',signature:signRollback(active,live.prior,agent.signingKey)})
          : await agent.release(revision,template,active)
        await device.settle()
        await device.poll()
        const after = device.get()
        const verified = reply?.ok && reply.active===revision && reply.digest===digest &&
          reply.rendered==='Total 12.50' && after.state==='online' && after.active===revision &&
          after.digest===digest && after.price==='12.50'
        await log(verified ? 'verified' : (reply?.ok===false ? 'rejected' : 'unconfirmed'))
        return !!verified
      }
    }
    return source
  }
  for (const file of await readdir(dir)) {
    if (!/^device-[a-f0-9]{8}\.json$/.test(file)) continue
    const source = await connect(await load(join(dir,file)))
    if (file!=='device-'+source.id+'.json') throw Error('Identity changed')
    records.push(source)
  }
  let enrolling = false
  async function enroll({code,name,site,device},authorized) {
    if (enrolling || !label(name) || !label(site) || typeof code!=='string' || !/^[a-f0-9]{16}$/.test(code)) throw Error()
    enrolling = true
    try {
      const path = join(dir,'invite-'+sha256(code)+'.json')
      const {expires,...row} = await load(path)
      if (device!==undefined && device!==row.pin.slice(0,8)) throw Error('Pair mismatch')
      if (!Number.isSafeInteger(expires) || expires<=Date.now()) throw Error()
      Object.assign(row,{name,site})
      const source = await connect(row)
      const status = await source.exchange({op:'status'})
      if (typeof status?.ok!=='boolean' || expires<=Date.now() || !await authorized()) throw Error()
      await unlink(path)
      await save(rowPath(source.id),row)
      records.push(source)
      return source
    } finally { enrolling=false }
  }
  return {sources:records.slice(),enroll}
}
