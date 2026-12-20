// Local console. Paired recovery requires opt-in at both ends and a current incident.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { generateKeyPairSync } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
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
  const status = await exchange({ op: 'status' })
  if (status?.ok === false) {
    const ticket = status.recovery
    const info = policyView(status)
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
    ...policyView(status), price, failures: logs.entries.length,
    last: last ? { ...priceFeatures(last.message), revision: revision(last.revision) ? last.revision : null,
      kind: /^Quote check failed:/.test(last.message) ? 'quote'
        : last.message === 'Worker stopped' ? 'stopped' : 'other' } : null
  }
}

export async function pairedSource(root, allowRecovery = false) {
  const { env } = await pairedEnvironment(await realpath(root), 'developer', true)
  const pin = env.SHARES_DEVICE_FINGERPRINT
  if (!hash(pin)) throw Error('Invalid device pin')
  return { id:pin.slice(0, 8), allowRecovery, exchange:request => callDevice(request, env) }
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

export function monitor(source) {
  let lastSeen = null, snapshot = { state: 'waiting' }, pending
  function poll() {
    if (!pending) pending = observe(source.exchange).then(value => {
      snapshot = value
      lastSeen = Date.now()
    }, () => { snapshot = { state: 'offline' } }).finally(() => { pending = null })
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

export async function serve(sources) {
  if (!sources.length || sources.length > 12 || new Set(sources.map(s => s.id)).size !== sources.length)
    throw Error('Choose 1 to 12 distinct devices.')
  const local = sources.length === 1 && typeof sources[0].action === 'function'
  const mode = local ? 'sandbox' : sources.some(s=>s.allowRecovery) ? 'recovery' : 'paired'
  const devices = sources.map(monitor)
  const page = (await read('docs/index.html')).replace('data-mode="demo"', 'data-mode="' + mode + '"')
    .replace('<script src="modules.js"></script>', '')
    .replace('href="lab.html"', 'href="https://hajw1215-sketch.github.io/shares/lab.html"')
  const files = new Map([
    ['/', ['text/html', page]],
    ['/diagnosis.js', ['text/javascript', await read('docs/diagnosis.js')]],
    ['/dashboard.js', ['text/javascript', await read('docs/dashboard.js')]],
    ['/dashboard.css', ['text/css', await read('docs/dashboard.css')]],
    ['/mark.svg', ['image/svg+xml', await read('docs/mark.svg')]]
  ])
  let busy = false
  const server = createServer(async (req, res) => {
    const send = (code, body = '', type = 'text/plain') => {
      res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" })
      res.end(body)
    }
    const host = '127.0.0.1:' + server.address().port
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host)
      || req.headers['sec-fetch-site'] === 'cross-site') return send(403)
    const path = req.url.split('?')[0]
    if (files.has(path) && req.method === 'GET') {
      const [type, body] = files.get(path)
      return send(200, body, type)
    }
    if (req.headers['x-shares'] !== 'dashboard') return send(403)
    if (path === '/state' && req.method === 'GET')
      return send(200, JSON.stringify(devices.map(d => d.get())), 'application/json')
    const restore = path === '/resume' && mode !== 'paired'
    if (req.method !== 'POST' || (!restore && (!local || !['/repair', '/replay', '/drill'].includes(path))))
      return send(404)
    if (req.headers.origin !== 'http://' + host) return send(403)
    if (busy) return send(409)
    busy = true
    try {
      if (restore) {
        const device = devices.find(d => d.get().id === req.headers['x-device'])
        const incident = req.headers['x-incident']
        if (!device || !incidentId(incident) || !await device.resume(incident)) return send(409)
        return send(204)
      }
      await sources[0].action(path.slice(1))
      // Let any overlapping status read settle before sampling the completed release.
      await devices[0].settle()
      await devices[0].poll()
      send(204)
    } catch { send(503) } finally { busy = false }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const refresh = () => devices.forEach(d => { void d.poll() })
  refresh()
  const timer = setInterval(refresh, 2000)
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    async close() {
      clearInterval(timer)
      await new Promise(done => { server.close(done); server.closeAllConnections() })
      await Promise.all(sources.map(s => s.close?.()))
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const usage = 'npm run dashboard [-- --auto-recover]  |  npm run dashboard -- --pair <pair-root> [--pair <another-root>]  |  npm run dashboard -- --recover-pair <pair-root>'
  if (args.length === 1 && args[0] === '--help') console.log(usage)
  else {
    const sources = []
    try {
      const local = !args.length || (args.length === 1 && args[0] === '--auto-recover')
      if (local) sources.push(await sandbox(!!args.length))
      for (let i = 0; !local && i < args.length; i += 2) {
        if (!['--pair','--recover-pair'].includes(args[i]) || !args[i+1] || args[i+1].startsWith('--')) throw Error()
        sources.push(await pairedSource(args[i+1], args[i] === '--recover-pair'))
      }
      const app = await serve(sources)
      console.log((local ? 'Local signed sandbox' : args.includes('--recover-pair') ? 'Paired devices · recovery requested' : 'Paired devices · read only') + '  ' + app.url)
      const stop = () => { process.off('SIGINT', stop); process.off('SIGTERM', stop); void app.close() }
      process.on('SIGINT', stop)
      process.on('SIGTERM', stop)
    } catch {
      await Promise.all(sources.map(s => s.close?.()))
      console.error('Cannot start dashboard. Check the pair folders and device pins.\n' + usage)
      process.exitCode = 1
    }
  }
}
