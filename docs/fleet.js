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
  book.events = saved.events.map(({at,kind,change,ms,delivery}) => {
    if (!stamp(at) || !kinds.includes(kind) || !changes.includes(change)
      || !(ms === null || stamp(ms)) || !deliveries.includes(delivery)) throw Error('Invalid event')
    return {at,kind,change,ms,delivery:delivery === 'queued' ? 'unknown' : delivery}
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
