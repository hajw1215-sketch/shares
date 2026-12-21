// Shared by the developer monitor and the isolated browser simulation.
// Store transitions, never status payloads, orders, recovery tickets or log text.
const kinds = ['link','worker','quote','held','failed','verified','idle']
const changes = ['opened','cleared','observed']
const deliveries = ['off','preview','queued','sent','failed','unknown']
const stamp = n => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000

export function incidentBook(saved) {
  const book = { events:[], link:null, worker:null, quote:null, phase:null, idle:false }
  if (saved === undefined) return book
  if (!saved || !Array.isArray(saved.events) || saved.events.length > 100) throw Error('Invalid history')
  for (const key of ['link','worker','quote']) {
    if (saved[key] !== null && !stamp(saved[key])) throw Error('Invalid history marker')
    book[key] = saved[key]
  }
  if (saved.phase !== null && !['held','failed','verified','pending','armed'].includes(saved.phase))
    throw Error('Invalid policy state')
  book.phase = saved.phase
  book.idle = saved.idle === true
  book.events = saved.events.map(({at,kind,change,ms,delivery,channels}) => {
    if (!stamp(at) || !kinds.includes(kind) || !changes.includes(change)
      || !(ms === null || stamp(ms)) || !deliveries.includes(delivery)) throw Error('Invalid event')
    const row = {at,kind,change,ms,delivery:delivery === 'queued' ? 'unknown' : delivery}
    if (channels) {
      row.channels = {}
      for (const name of ['telegram','discord','webhook','pushover'])
        if (['failed','sent'].includes(channels[name])) row.channels[name] = channels[name]
    }
    return row
  })
  return book
}

export function track(book, d, at, delivery) {
  const added = []
  if (d.state === 'waiting') return added
  function record(kind, change, ms = null, notify = true) {
    const row = {at,kind,change,ms,delivery:notify ? delivery : 'off'}
    book.events.unshift(row)
    if (book.events.length > 100) book.events.pop()
    added.push(row)
  }
  function transition(kind, down) {
    if (down && book[kind] === null) {
      book[kind] = at
      record(kind,'opened')
    } else if (!down && book[kind] !== null) {
      record(kind,'cleared',Math.max(0,at-book[kind]))
      book[kind] = null
    }
  }
  transition('link',d.state === 'offline')
  // Losing contact or seeing an empty agent cannot confirm recovery.
  if (d.state === 'offline') return added
  if (d.state === 'online' || d.state === 'unavailable') transition('worker',d.state === 'unavailable')
  if (d.state === 'idle' && !book.idle) record('idle','observed',null,false)
  book.idle = d.state === 'idle'
  const phase = d.policy?.phase ?? null
  if (phase !== book.phase) {
    if (phase === 'held' || phase === 'failed') record(phase,'observed')
    if (phase === 'verified') record(phase,'observed',d.policy.elapsedMs,false)
    book.phase = phase
  }
  if (d.state === 'online' || d.state === 'idle') {
    // A journal entry may be historical. Never page an operator on this alone.
    const quote = d.last?.kind === 'quote' ? d.failures : null
    if (quote !== null && quote !== book.quote) record('quote','observed',null,false)
    book.quote = quote
  }
  return added
}

// Rank the operator's next step from the local prediction, live capabilities and
// recent history. No recommendation contains a command or an executable action.
export function recommend(d, prediction, events, now) {
  const recent = events.filter(e => e.kind === 'worker' && e.change === 'opened'
    && now >= e.at && now-e.at <= 3600000).length
  const result = (plan, check) => ({plan,check,recent})
  if (d.state === 'offline') return result('contact','fresh')
  if (d.state === 'waiting') return result('wait','fresh')
  if (d.state === 'idle') return result('empty','receipt')
  if (d.policy?.phase === 'failed' || prediction === 'verification') return result('inspect','signature')
  if (d.state === 'unavailable') {
    if (d.policy?.phase === 'pending') return result('wait','receipt')
    if (d.policy?.phase === 'held' || prediction === 'repeat' || recent > 1) return result('escalate','stable')
    if (prediction === 'slow') return result('load','stable')
    if (!d.recovery || !['exercise','worker'].includes(prediction)) return result('inspect','fresh')
    return result('restore','receipt')
  }
  if (prediction === 'sign') return result('subtract','discount')
  if (prediction === 'double') return result('once','discount')
  if (['missing','pricing'].includes(prediction)) return result('formula','discount')
  if (recent > 1) return result('watch','stable')
  if (prediction === 'unknown') return result('inspect','fresh')
  return result('monitor','stable')
}

export function formatAlert({device,at,kind,change,ms,program}) {
  if (kind==='program') return ['ShareS',device,program,
    {cpu:'Sustained high CPU',memory:'Sustained high memory',both:'High CPU and memory',retry:'Restart unconfirmed, retry scheduled',held:'Automatic restart paused, review locally',stopped:'Stopped',hung:'Not responding',missing:'Service not found',paused:'Service paused',recovered:'Recovered'}[change],
    ms===null?'':(ms/1000).toFixed(1)+' s',new Date(at).toISOString()].filter(Boolean).join(' · ')
  const cause = {worker:'Worker outage',link:'Connection loss',held:'Automatic restart paused',failed:'Recovery unconfirmed'}[kind]
  return ['ShareS',device,cause,change,ms === null ? '' : (ms/1000).toFixed(1)+' s',new Date(at).toISOString()]
    .filter(Boolean).join(' · ')
}

// Metrics count observations in a rolling window. Only closed worker outages
// contribute to the mean. An empty sample is distinct from a zero duration.
export function report(devices,days,now) {
  const since = now-days*86400000
  function tally(events) {
    const rows = events.filter(e=>e.at>=since && e.at<=now)
    const count = (kind,change)=>rows.filter(e=>e.kind===kind && e.change===change).length
    const closed = rows.filter(e=>e.kind==='worker' && e.change==='cleared' && e.ms!==null)
    return {
      worker:count('worker','opened'), link:count('link','opened'), restored:closed.length,
      meanMs:closed.length ? Math.round(closed.reduce((sum,e)=>sum+e.ms,0)/closed.length) : null,
      verified:count('verified','observed'), held:count('held','observed'),
      failedAlerts:rows.filter(e=>['failed','unknown'].includes(e.delivery)).length
    }
  }
  return {
    since,until:now,totals:tally(devices.flatMap(d=>d.events??[])),
    rows:devices.map(d=>({device:d.id,...tally(d.events??[])}))
  }
}

export function reportCsv(data) {
  const columns = ['device','worker','link','restored','meanMs','verified','held','failedAlerts']
  const rows = [...data.rows,{device:'ALL',...data.totals}]
  return ['fromUTC,toUTC,'+columns.join(','),...rows.map(row=>[
    new Date(data.since).toISOString(),new Date(data.until).toISOString(),
    ...columns.map(key=>key==='device' ? 'id-'+row.device.replace(/[^a-z0-9_-]/gi,'') : row[key] ?? '')
  ].join(','))].join('\r\n')+'\r\n'
}
