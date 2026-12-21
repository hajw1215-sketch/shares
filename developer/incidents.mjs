import { programAlerts } from './program-alerts.mjs'
import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { incidentBook, track, formatAlert } from '../docs/fleet.js'

// Only the developer's launch environment can select a destination.
export function webhook(raw,transport = fetch) {
  const url = new URL(raw)
  const local = ['127.0.0.1','[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
      || url.username || url.password || url.hash) throw Error('Invalid alert endpoint')
  return async event => {
    const response = await transport(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify(event)})
    await response.body?.cancel()
    if (!response.ok) throw Error('Webhook declined')
  }
}

// Endpoint secrets stay in the developer process. Never include exception text in history.
export function destinations(env, transport = fetch) {
  const channels = {}
  const post = async (url,body) => {
    const response = await transport(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    if (!response.ok) { await response.body?.cancel(); throw Error('Delivery failed') }
    return response.json()
  }
  if (env.SHARES_ALERT_URL) channels.webhook = webhook(env.SHARES_ALERT_URL,transport)
  const token = env.SHARES_TELEGRAM_TOKEN, chat = env.SHARES_TELEGRAM_CHAT
  if (token || chat) {
    if (!/^\d{5,20}:[a-zA-Z0-9_-]{20,128}$/.test(token) || !/^(?:-?\d{1,20}|@[a-zA-Z0-9_]{5,32})$/.test(chat))
      throw Error('Invalid Telegram settings')
    channels.telegram = async e=>{
      const result = await post('https://api.telegram.org/bot'+token+'/sendMessage',{chat_id:chat,text:formatAlert(e)})
      if (result?.ok !== true || !Number.isInteger(result.result?.message_id)) throw Error('Unconfirmed Telegram message')
    }
  }
  if (env.SHARES_DISCORD_WEBHOOK) {
    const url = new URL(env.SHARES_DISCORD_WEBHOOK)
    if (url.origin !== 'https://discord.com' || url.username || url.password || url.search || url.hash ||
        !/^\/api(?:\/v10)?\/webhooks\/\d{5,24}\/[A-Za-z0-9._-]{20,200}$/.test(url.pathname))
      throw Error('Invalid Discord settings')
    url.searchParams.set('wait','true')
    channels.discord = async e=>{
      const result = await post(url,{content:formatAlert(e),allowed_mentions:{parse:[]}})
      if (!/^\d+$/.test(result?.id)) throw Error('Unconfirmed Discord message')
    }
  }
  const pushToken = env.SHARES_PUSHOVER_TOKEN, recipient = env.SHARES_PUSHOVER_USER
  if (pushToken || recipient) {
    if (![pushToken,recipient].every(value=>typeof value==='string' && /^[A-Za-z0-9]{30}$/.test(value)))
      throw Error('Invalid Pushover settings')
    let queue = Promise.resolve()
    channels.pushover = e=>{
      const next = queue.then(async ()=>{
        const reply = await post('https://api.pushover.net/1/messages.json',{
          token:pushToken,user:recipient,title:'ShareS · '+e.device,message:formatAlert(e)
        })
        if (reply?.status!==1 || !reply.request) throw Error('Push unconfirmed')
      })
      queue = next.catch(()=>{})
      return next
    }
  }
  if (!Object.keys(channels).length) throw Error('No alert destination configured')
  const send = async e=>Object.fromEntries(await Promise.all(Object.entries(channels).map(async ([name,fn])=>{
    try { await fn(e); return [name,'sent'] } catch { return [name,'failed'] }
  })))
  send.channels = Object.keys(channels)
  const chatNames=send.channels.filter(key=>key==='telegram' || key==='discord')
  if (env.SHARES_PROGRAM_ALERTS==='1' && chatNames.length) {
    send.program=async event=>Object.fromEntries(await Promise.all(chatNames.map(async key=>{
      try { await channels[key](event);return [key,'sent'] }
      catch { return [key,'failed'] }
    })))
  }
  return send
}

export async function recorder(source, {directory, notify} = {}) {
  const programs=programAlerts(source.id,notify)
  const key = source.pin ?? source.id
  if (!/^[a-z0-9_-]{1,64}$/i.test(key)) throw Error('Invalid history key')
  const path = directory && join(directory, key + '.json')
  let book = incidentBook(), status = path ? 'disk' : 'memory'
  if (path) {
    try {
      await mkdir(directory,{recursive:true,mode:0o700})
      book = incidentBook(JSON.parse(await readFile(path,'utf8')))
    } catch (err) {
      // Never replace unreadable history.
      if (err.code !== 'ENOENT') status = 'error'
    }
  }
  let writes = Promise.resolve(), alerts = Promise.resolve(), queued = 0
  function save() {
    if (status !== 'disk') return
    const data = JSON.stringify(book)
    writes = writes.then(async () => {
      if (status !== 'disk') return
      const tmp = path + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(tmp,data,{flag:'wx',mode:0o600,flush:true})
        await rename(tmp,path)
      } catch {
        status = 'error'
        await unlink(tmp).catch(()=>{})
      }
    })
  }
  function sample(d) {
    programs.sample(d.programs)
    const before = JSON.stringify([book.phase,book.quote,book.idle])
    const added = track(book,d,Date.now(),notify ? 'queued' : 'off')
    if (!added.length && before === JSON.stringify([book.phase,book.quote,book.idle])) return
    // Per-device ordering and bounded queues. Slow receivers never block monitoring.
    for (const row of added) {
      if (row.delivery !== 'queued') continue
      if (queued >= 8) { row.delivery = 'failed'; continue }
      queued++
      const {at,kind,change,ms} = row
      alerts = alerts.then(async () => {
        try {
          const result = await notify({device:source.id,at,kind,change,ms})
          if (notify.channels) row.channels = result
          row.delivery = row.channels && Object.values(row.channels).includes('failed') ? 'failed' : 'sent'
        } catch { row.delivery = 'failed' }
        queued--
        save()
      })
    }
    save()
  }
  return {
    sample,
    programRows:programs.view,
    view:() => ({events:book.events,storage:status,alerts:!!notify,channels:notify?.channels ?? []}),
    async drain() { await programs.drain(); await alerts; await writes }
  }
}
