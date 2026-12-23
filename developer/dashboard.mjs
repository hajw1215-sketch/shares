import {desk,portal} from './desk.mjs'
import { screenBroker } from './screens.mjs'
import { trayStop } from '../shared/tray.mjs'
import { programAlerts } from './program-alerts.mjs'
import { watchPrograms,publicRows,catalog } from '../field/programs.mjs'
import { planner } from './planner.mjs'
import { history as versionHistory } from '../field/state.mjs'
// Local console. Paired recovery requires opt-in at both ends and a current incident.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { runBatch } from './audit.mjs'
import { generateKeyPairSync,randomUUID } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { resolve, dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { createServer as httpsServer } from 'node:https'
import { localPeers } from '../shared/network.mjs'
import { accounts, body as requestBody } from './accounts.mjs'
import { recorder, destinations } from './incidents.mjs'
import { fileURLToPath } from 'node:url'
import { FieldAgent } from '../field/agent.mjs'
import { callDevice } from '../shared/network.mjs'
import { pairedEnvironment } from './trial.mjs'
import { DeveloperAgent } from './agent.mjs'
import { compileWat } from './wat.mjs'

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8')
const revision = s => typeof s === 'string' && /^[a-z0-9][a-z0-9_.-]{0,63}$/i.test(s)
const hash = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const staleAfter = 10000
const incidentId = id => typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)

// Project only enum values, counters and verified identities from the field.
function policyView(status) {
  const p = status?.policy
  const count = n => Number.isSafeInteger(n) && n >= 0
  if (!p || !['armed','pending','verified','held','failed'].includes(p.phase)
      || !count(p.attempts) || !count(p.successes) || p.successes > p.attempts) return {}
  const policy = { phase:p.phase, attempts:p.attempts, successes:p.successes }
  if (p.phase !== 'armed') {
    if (!['exit','signal','error','drill','timeout'].includes(p.reason)
      || !hash(p.digest) || !revision(p.revision)) return {}
    if (p.phase === 'verified' && (!status.ok || p.digest !== status.digest || p.revision !== status.active
        || status.rendered !== 'Total 12.50' || !p.successes || !count(p.elapsedMs))) return {}
    if (status.ok && ['pending','held'].includes(p.phase)) return {}
    Object.assign(policy, { reason:p.reason, digest:p.digest, revision:p.revision })
    if (count(p.elapsedMs)) policy.elapsedMs = p.elapsedMs
  }
  return { policy }
}

// Derive a normalized pricing feature without exposing the order or log.
function priceFeatures(message) {
  const match = /^Quote check failed: qty=(\d+) unitCents=(\d+) discountCents=(\d+) expected=(\d+) actual=(-?\d+)$/.exec(message)
  if (!match) return {}
  const [q,u,d,expected,actual] = match.slice(1).map(Number)
  if (![q,u,d,expected,actual,q*u].every(Number.isSafeInteger) || !d || q*u <= d
      || expected !== q*u-d || actual === expected) return {}
  return { delta: Math.max(-5,Math.min(5,(actual-expected)/d)) }
}

// Never forward a raw log, template, network address, or exception to the browser.
export async function observe(exchange) {
  const status = await exchange({ op: 'status', dashboard:true })
  const details = {}
  if (status?.screenReady===true) details.screenReady=true
  if (status?.programs) details.programs=publicRows(status.programs)
  if (status?.versions) details.versions=versionHistory(status.versions)
  if (status?.resources) {
    const percent = n=>Number.isFinite(n) && n>=0 && n<=100 ? n : null
    const {cpu,memory,disk} = status.resources
    details.resources = {cpu:percent(cpu),memory:percent(memory),disk:percent(disk)}
  }
  const prior = status?.prior
  if (status?.ok && status.digest && incidentId(prior?.id) && revision(prior.revision) && hash(prior.digest))
    details.prior = {id:prior.id,revision:prior.revision,digest:prior.digest}
  if (status?.ok === false) {
    const ticket = status.recovery
    const info = {...details,...policyView(status)}
    if (!ticket || !incidentId(ticket.id) || !revision(ticket.revision) || !hash(ticket.digest))
      return { state:'unavailable', ...info, ...(info.policy?.reason ? { last:{kind:'stopped',revision:info.policy.revision} } : {}) }
    return { state:'unavailable', ...info, recovery:{id:ticket.id, revision:ticket.revision, digest:ticket.digest},
      last:{revision:ticket.revision, kind:'stopped'} }
  }
  if (status?.ok !== true || (status.active !== null && !revision(status.active))
    || (status.digest !== undefined && (!status.active || !hash(status.digest)))) throw Error('Bad status')
  const logs = await exchange({ op: 'logs' })
  if (!logs?.ok || !Array.isArray(logs.entries)) throw Error('Bad journal')
  const last = logs.entries.at(-1)
  const price = status.digest && /^Total [0-9]{1,8}\.\d{2}$/.test(status.rendered) ? status.rendered.slice(6) : null
  return {
    state: status.active ? 'online' : 'idle', active: status.active, digest: status.digest ?? null,
    ...details,...policyView(status), price, failures: logs.entries.length,
    last: last ? { ...priceFeatures(last.message), revision: revision(last.revision) ? last.revision : null,
      kind: /^Quote check failed:/.test(last.message) ? 'quote'
        : last.message === 'Worker stopped' ? 'stopped' : 'other' } : null
  }
}

export async function pairedSource(root, allowRecovery = false) {
  const { env } = await pairedEnvironment(await realpath(root), 'developer', true)
  const pin = env.SHARES_DEVICE_FINGERPRINT
  if (!hash(pin)) throw Error('Invalid device pin')
  return { pin, id:pin.slice(0, 8), allowRecovery, exchange:request => callDevice(request, env) }
}

export async function loadFleet(file, pair = pairedSource) {
  const rows = JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''))
  if (!Array.isArray(rows) || !rows.length || rows.length > 12) throw Error('Invalid fleet')
  const label = s => typeof s === 'string' && /^[\p{L}\p{N} ._-]{1,36}$/u.test(s) && s.trim() === s
  const names = new Set()
  return Promise.all(rows.map(async row => {
    if (!row || !label(row.name) || !label(row.site) || names.has(row.name)
        || typeof row.pair !== 'string' || !row.pair.trim()
        || ![true,false,undefined].includes(row.recover)
        || Object.keys(row).some(k=>!['site','name','pair','recover'].includes(k))) throw Error('Invalid device')
    names.add(row.name)
    const source = await pair(resolve(dirname(file),row.pair),row.recover === true)
    return {...source,name:row.name,site:row.site}
  }))
}

export async function sandbox(autoRecover = false) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const field = new FieldAgent(publicKey, { allowRecovery:true, drill:true, autoRecover })
  const exchange = request => field.handle(request)
  const agent = new DeveloperAgent(exchange, privateKey)
  const builds = {}
  for (const name of ['baseline', 'broken', 'repaired']) {
    builds[name] = await compileWat(await read('examples/kiosk.' + name + '.wat'))
  }
  async function release(name) {
    const result = await agent.release(name, builds[name].template)
    const expected = name === 'broken' ? 'baseline' : name
    if (result.ok !== (name !== 'broken') || result.active !== expected || result.digest !== builds[expected].digest)
      throw Error('Unexpected release result')
  }
  async function action(op) {
    if (op === 'drill') {
      const child = field.child
      if (!child?.connected) throw Error('No running local worker')
      const exited = once(child, 'exit')
      if (!field.stopForDrill()) throw Error('Worker unavailable')
      await exited
      return
    }
    if (op === 'repair') return release('repaired')
    if (op !== 'replay') throw Error('Unknown step')
    await release('baseline')
    await release('broken')
  }
  try {
    await action('replay')
    return { id:'01', allowRecovery:true, exchange, action, close: () => field.close() }
  } catch (err) {
    await field.close()
    throw err
  }
}

export function monitor(source, onSample = () => {}) {
  let lastSeen = null, snapshot = { state: 'waiting' }, pending
  function poll() {
    if (!pending) pending = observe(source.exchange).then(value => {
      snapshot = value
      lastSeen = Date.now()
    }, () => { snapshot = { state: 'offline' } }).then(() => onSample(get())).finally(() => { pending = null })
    return pending
  }
  function get(now = Date.now()) {
    const stale = lastSeen && now - lastSeen > staleAfter
    const data = { id: source.id, lastSeen, ...(stale ? { state: 'offline' } : snapshot) }
    if (!source.allowRecovery) delete data.recovery
    return data
  }
  async function resume(id) {
    const ticket = get().recovery
    if (!ticket || ticket.id !== id) return false
    // Never resend when the response is lost. A fresh status read reconciles it.
    let reply
    try {
      reply = await source.exchange({op:'resume', incident:id})
    } finally {
      await pending
      await poll()
    }
    const live = get()
    if (!reply?.ok || reply.active !== ticket.revision || reply.digest !== ticket.digest
        || live.state !== 'online' || live.digest !== ticket.digest || live.active !== ticket.revision
        || reply.rendered !== 'Total 12.50' || live.price !== '12.50') throw Error('Readback mismatch')
    return true
  }
  return { poll, get, resume, settle: () => pending }
}

export async function serve(sources, options = {}) {
  const {center,https,audit} = options
  if ((!sources.length && !center) || sources.length > 12 || new Set(sources.map(s => s.id)).size !== sources.length)
    throw Error('Choose 1 to 12 distinct devices.')
  const local = !center && sources.every(s => typeof s.action === 'function')
  if (!local && sources.some(s => s.action)) throw Error('Cannot mix real and test sources')
  const access = await accounts(options.accountFile,audit)
  if (https && (!center || access.needsSetup())) throw Error('Initialize the administrator locally before enabling HTTPS.')
  const address = https ? https.address : '127.0.0.1'
  const accept = https ? localPeers(address) : null
  const books = await Promise.all(sources.map(s=>recorder(s,options)))
  let closing = false
  const mode = center ? 'center' : local ? 'sandbox' : sources.some(s=>s.allowRecovery) ? 'recovery' : 'paired'
  const devices = sources.map((source,i)=>monitor(source,d=>{
    if (!closing) books[i].sample(d)
  }))
  const page = (await read('docs/index.html')).replace('data-mode="demo"', 'data-mode="' + mode + '"')
    .replace('<script src="modules.js"></script>', '')
    .replace('href="lab.html"', 'href="https://hajw1215-sketch.github.io/shares/lab.html"')
  const files = new Map([
    ['/', ['text/html', page]],
    ['/qr-reader.js', ['text/javascript', await read('docs/qr-reader.js')]],
    ['/poster.js', ['text/javascript', await read('docs/poster.js')]],
    ['/paint.js', ['text/javascript', await read('docs/paint.js')]],
    ['/examples.js', ['text/javascript', await read('docs/examples.js')]],
    ['/desk.js', ['text/javascript', await read('docs/desk.js')]],
    ['/desk.css', ['text/css', await read('docs/desk.css')]],
    ['/quality.js', ['text/javascript', await read('docs/quality.js')]],
    ['/screens.js', ['text/javascript', await read('docs/screens.js')]],
    ['/programs.js', ['text/javascript', await read('docs/programs.js')]],
    ['/plans.js', ['text/javascript', await read('docs/plans.js')]],
    ['/operations.js', ['text/javascript', await read('docs/operations.js')]],
    ['/center.js', ['text/javascript', await read('docs/center.js')]],
    ['/access.js', ['text/javascript', await read('docs/access.js')]],
    ['/fleet.js', ['text/javascript', await read('docs/fleet.js')]],
    ['/diagnosis.js', ['text/javascript', await read('docs/diagnosis.js')]],
    ['/dashboard.js', ['text/javascript', await read('docs/dashboard.js')]],
    ['/dashboard.css', ['text/css', await read('docs/dashboard.css')]],
    ['/mark.svg', ['image/svg+xml', await read('docs/mark.svg')]]
  ])
  const busy = new Set()
  const performer = ({action,actor,batch,authorized})=>async item=>{
    const i = sources.findIndex(s=>s.id===item.id)
    const source = sources[i]
    const target = source?.id ?? 'unknown'
    const info = {batch}
    const finish = async result=>{
      await audit.record(actor,action,target,result,info)
      return result
    }
    if (!source?.deploy || !await authorized()) return finish('denied')
    if (busy.has(item.id)) return finish('busy')
    busy.add(item.id)
    try {
      const current = devices[i].get()
      if (!['online','idle'].includes(current.state)) return await finish('unavailable')
      const goal = action==='rollback' ? current.prior : source.update
      if (!goal || item.from!==current.active || item.previous!==current.digest ||
          item.target!==goal.revision || item.digest!==goal.digest) return await finish('stale')
      Object.assign(info,{revision:goal.revision,digest:goal.digest})
      await finish('started')
      const before = source.attempt
      const ok = await source.deploy(item,actor,devices[i],authorized,action)
      return await finish(ok ? 'verified' : source.attempt!==before ? source.attempt.result : 'stale')
    } catch { return await finish('unconfirmed') }
    finally { busy.delete(item.id) }
  }
  const plans=options.planDir && await planner({dir:options.planDir,sources,devices,access,audit,busy,performer,closing:()=>closing})
  const screens=center && !https && audit && screenBroker({sources,devices,audit})
  const localAlerts=programAlerts('Management PC',options.notify)
  const programs=center && options.planDir && await watchPrograms(join(options.planDir,'programs.json'),undefined,localAlerts.sample)
  const hub=center&&!https&&options.planDir&&audit&&await desk({dir:options.planDir,audit,identity:access.identity,active:access.current,env:options.deskEnv})
  let guest
  const server = https ? httpsServer({key:https.key,cert:https.cert,minVersion:'TLSv1.3'}) : createServer()
  const authority = ()=>address+(https && server.address().port===443 ? '' : ':'+server.address().port)
  const origin = ()=>(https ? 'https://' : 'http://')+authority()
  server.on('request',async (req, res) => {
    const send = (code, body = '', type = 'text/plain') => {
      res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" })
      res.end(body)
    }
    if (closing || (accept && !accept(req.socket.remoteAddress))) return send(403)
    const host = authority()
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin())
      || req.headers['sec-fetch-site'] === 'cross-site') return send(403)
    const path = req.url.split('?')[0]
    if (files.has(path) && req.method === 'GET') {
      const [type, body] = files.get(path)
      return send(200,path === '/' && access.needsSetup() ? body.replace('<html ','<html data-setup="yes" ') : body,type)
    }
    if (req.headers['x-shares'] !== 'dashboard') return send(403)
    if (req.method === 'POST' && req.headers.origin !== origin()) return send(403)
    if (!await access.current()) return send(401)
    if (hub&&path==='/factor')return access.handle(req,path,send)
    if (['/login','/logout','/users'].includes(path)) return access.handle(req,path,send)
    const session = access.session(req)
    if (!session) return send(401)
    if (path==='/desk') {
      if(!guest||req.method!=='POST'||!session.mfa||session.role==='viewer')return send(403)
      const valid=async()=>!closing&&await access.current()&&access.session(req)?.token===session.token
      try{
        const input=await requestBody(req,25000)
        const reply=await hub.controller(input,session,valid)
        if(!await valid())return send(403)
        return send(200,JSON.stringify({...reply,portal:guest.url}),'application/json')
      }catch{return send(409)}
    }
    if (path==='/screens') {
      if (!screens || req.method!=='POST' || session.role==='viewer') return send(403)
      const valid=async()=>!closing && await access.current() && access.session(req)?.token===session.token
      try {
        const data=await requestBody(req,25000)
        const result=await screens.use(data,session,valid)
        if (!await valid()) return send(403)
        return send(200,JSON.stringify(result),'application/json')
      } catch { return send(409) }
    }
    if (programs && path==='/catalog' && req.method==='GET') {
      if (https || session.role!=='admin' || process.platform!=='win32') return send(403)
      try {
        const items=await catalog()
        if (closing || !await access.current() || access.session(req)?.role!=='admin') return send(403)
        return send(200,JSON.stringify(items),'application/json')
      } catch { return send(503) }
    }
    if (programs && path==='/programs') {
      const editable=!https && session.role==='admin' && process.platform==='win32'
      if (req.method==='POST') {
        if (!editable) return send(403)
        try {
          const data=await requestBody(req,1024)
          const action=data?.action==='add'?'watch':'unwatch'
          await audit.record(session.name,action,'console','started')
          await programs.change(data,async()=>!closing && await access.current() && access.session(req)?.role==='admin')
          await audit.record(session.name,action,'console','ok')
        } catch {
          await audit.record(session.name,'programs','console','rejected').catch(()=>{})
          return send(400)
        }
      } else if (req.method!=='GET') return send(405)
      return send(200,JSON.stringify({editable,windows:process.platform==='win32',rows:localAlerts.view(programs.snapshot())}),'application/json')
    }
    if (plans && path==='/plans') {
      if (session.role!=='admin') return send(403)
      if (req.method==='GET') return send(200,JSON.stringify(plans.list()),'application/json')
      if (req.method!=='POST') return send(405)
      try {
        const data=await requestBody(req,8192)
        const rows=await plans.change(session.name,data,async()=>!closing && await access.current() && access.session(req)?.role==='admin')
        return send(200,JSON.stringify(rows),'application/json')
      } catch {
        await audit.record(session.name,'plans','console','rejected').catch(()=>{})
        return send(409)
      }
    }
    if (audit && path==='/audit' && req.method==='GET') {
      if (session.role!=='admin') return send(403)
      return send(200,JSON.stringify(await audit.list()),'application/json')
    }
    if (center && req.method==='POST' && ['/enroll','/deploy','/rollback','/batch'].includes(path)) {
      if (session.role!=='admin') {
        await audit?.record(session.name,path.slice(1),'console','denied').catch(()=>{})
        return send(403)
      }
      const authorized = async ()=>!closing && await access.current() && access.session(req)?.role==='admin'
      try {
        const data = await requestBody(req,path==='/batch' ? 8192 : 2048)
        if (!await authorized()) return send(403)
        if (path==='/enroll') {
          await audit.record(session.name,'enroll','device','started')
          const source = await center.enroll(data,authorized)
          const book = await recorder(source,options)
          const device = monitor(source,d=>{ if (!closing) book.sample(d) })
          books.push(book)
          devices.push(device)
          sources.push(source)
          void device.poll()
          await audit.record(session.name,'enroll',source.id,'ok')
          return send(201,JSON.stringify({id:source.id}),'application/json')
        }
        const group = path==='/batch'
        const action = group ? data.action : path.slice(1)
        if (!['deploy','rollback'].includes(action)) return send(400)
        const batch = group ? randomUUID() : undefined
        const perform = performer({action,actor:session.name,batch,authorized})
        if (group) {
          const results = await runBatch(data.items,perform)
          return send(200,JSON.stringify({batch,results}),'application/json')
        }
        const result = await perform(data)
        return send(result==='verified' ? 204 : result==='denied' ? 403 : 409)
      } catch {
        await audit.record(session.name,path.slice(1),'console','rejected').catch(()=>{})
        return send(409)
      }
    }
    const snapshot = device => {
      const row = device.get()
      if (row.programs) row.programs=books[devices.indexOf(device)].programRows(row.programs)
      if (session.role === 'viewer') delete row.recovery
      if (row.prior) {
        if (!center || session.role!=='admin' || !sources.find(s=>s.id===row.id)?.deploy) delete row.prior
        else row.prior = {revision:row.prior.revision,digest:row.prior.digest}
      }
      return row
    }
    if (path === '/state' && req.method === 'GET')
      return send(200, JSON.stringify(devices.map(snapshot)), 'application/json')
    if (path === '/fleet' && req.method === 'GET') {
      const fleet = devices.map((d,i)=>({
        ...snapshot(d), ...(center && session.role==='admin' ? {update:sources[i].update,attempt:sources[i].attempt} : {}),
        routed:!!sources[i].routed, site:sources[i].site, name:sources[i].name, ...books[i].view()
      }))
      return send(200,JSON.stringify(fleet),'application/json')
    }
    const restore = path === '/resume' && mode !== 'paired'
    if (req.method !== 'POST' || (!restore && (!local || !['/repair', '/replay', '/drill'].includes(path))))
      return send(404)
    if (session.role === 'viewer') return send(403)
    const id = req.headers['x-device'] ?? (local && !restore && devices.length === 1 ? sources[0].id : null)
    const index = sources.findIndex(source=>source.id === id)
    if (index < 0 || busy.has(id) || closing) return send(409)
    const device = devices[index]
    busy.add(id)
    try {
      if (restore) {
        const incident = req.headers['x-incident']
        await audit?.record(session.name,'resume',id,'started')
        const ok = incidentId(incident) && await device.resume(incident)
        await audit?.record(session.name,'resume',id,ok ? 'verified':'rejected')
        return send(ok ? 204 : 409)
      }
      await sources[index].action(path.slice(1))
      // Let any overlapping status read settle before sampling the completed release.
      await device.settle()
      await device.poll()
      send(204)
    } catch {
      if (restore) await audit?.record(session.name,'resume',id,'unconfirmed').catch(()=>{})
      send(503)
    } finally { busy.delete(id) }
  })
  server.listen(options.port ?? 0, address)
  await once(server, 'listening')
  if(hub)try {guest=await portal(hub,options.deskEnv,options.deskPort)}
  catch(err){hub.close();server.close();await programs?.close();throw err}
  const refresh = () => devices.forEach((d,i) => {
    const current = d.get()
    if (current.state === 'offline') books[i].sample(current)
    void d.poll()
  })
  refresh()
  const timer = setInterval(refresh, 2000)
  const planTimer=plans && setInterval(()=>plans.tick().catch(()=>console.error('Check schedule storage and audit log.')),1000)
  return {
    setup:access.setup,
    url: origin(),
    async close() {
      closing = true
      clearInterval(timer)
      clearInterval(planTimer)
      guest?.close()
      if(hub)hub.close()
      if (screens) await screens.close()
      await plans?.drain()
      await new Promise(done => { server.close(done); server.closeAllConnections() })
      await Promise.all(sources.map(s => s.close?.()))
      await Promise.all(books.map(b=>b.drain()))
      if (programs) await programs.close()
      await localAlerts.drain()
      await audit?.drain()
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const usage = 'npm run dashboard -- [--auto-recover | --sandbox-fleet | --fleet <file> | (--pair|--recover-pair) <pair-root> ...] [--alerts]'
  if (args.length === 1 && args[0] === '--help') console.log(usage)
  else {
    const sources = []
    try {
      const alerts = args.at(-1) === '--alerts'
      if (alerts) args.pop()
      const notify = alerts ? destinations(process.env) : null
      const local = !args.length || (args.length === 1 && ['--auto-recover','--sandbox-fleet'].includes(args[0]))
      if (local && args[0] === '--sandbox-fleet') {
        for (const [id,site] of [['01','North'],['02','North'],['03','South']])
          sources.push({...await sandbox(id === '02'),id,site})
      } else if (local) sources.push(await sandbox(!!args.length))
      else if (args[0] === '--fleet' && args.length === 2) sources.push(...await loadFleet(args[1]))
      else for (let i = 0; i < args.length; i += 2) {
        if (!['--pair','--recover-pair'].includes(args[i]) || !args[i+1] || args[i+1].startsWith('--')) throw Error()
        sources.push(await pairedSource(args[i+1], args[i] === '--recover-pair'))
      }
      const directory = join(homedir(),'.shares',local ? 'sandbox-history' : 'fleet-history')
      const accountFile = join(homedir(),'.shares','accounts.json')
      const app = await serve(sources,{directory,notify,accountFile})
      if (app.setup) console.log('One-time administrator setup code: ' + app.setup)
      console.log((local ? 'Local signed sandbox' : sources.some(s=>s.allowRecovery) ? 'Paired devices · recovery requested' : 'Paired devices · read only') + '  ' + app.url)
      console.log('Devices: ' + sources.length + ' · Notifications: ' + (alerts ? 'enabled' : 'off'))
      if (process.platform==='win32' && process.env.SHARES_OPEN_BROWSER==='1') {
        const browser = spawn(join(process.env.SystemRoot,'explorer.exe'),[app.url],{stdio:'ignore'})
        browser.on('error',()=>console.error('Open the printed address in your browser.'))
        browser.unref()
      }
      const stop = () => { process.off('SIGINT', stop); process.off('SIGTERM', stop); void app.close() }
      process.on('SIGINT', stop)
      process.on('SIGTERM', stop)
      trayStop(stop)
    } catch {
      await Promise.all(sources.map(s => s.close?.()))
      console.error('Cannot start dashboard. Check the account store, fleet file, pair folders, pins and optional alert settings.\n' + usage)
      process.exitCode = 1
    }
  }
}
