'use strict'
// The static site never contacts an agent. Only the localhost server sets a different mode.
function browserFleet(builds) {
  function load(item) {
    const bytes = Uint8Array.from(atob(item.wasm), c => c.charCodeAt(0))
    return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.quote
  }
  const modules = {}
  for (const [name, item] of Object.entries(builds)) {
    modules[name] = load(item)
  }
  const cases = [[2,750,250],[2,120,350],[3,199,50],[2,750,0]]
  const fleet = ['01','02','03'].map(id => ({ id, connected:true, active:'baseline', failures:0, last:null }))
  function release(device, build) {
    const pass = cases.every(([q,u,d]) => modules[build](q,u,d) === Math.max(0,q*u-d))
    if (pass) { device.active = build; device.worker = modules[build] }
    else {
      device.failures = Math.min(50,device.failures+1)
      device.last = { revision:build, kind:'quote' }
    }
  }
  let serial = 0
  function crash(d) {
    d.worker = null
    d.recovery = { id:String(++serial), revision:d.active, digest:builds[d.active].digest }
    d.last = { revision:d.active, kind:'stopped' }
    d.failures = Math.min(50,d.failures+1)
  }
  for (const d of fleet) release(d,'baseline')
  release(fleet[0],'broken')
  release(fleet[1],'repaired')
  crash(fleet[1])
  fleet[2].connected = false
  return {
    read() {
      return fleet.map(d => {
        if (!d.connected) return { id:d.id, state:'offline', lastSeen:d.lastSeen ?? null }
        d.lastSeen = Date.now()
        if (!d.worker) return { id:d.id, state:'unavailable', lastSeen:d.lastSeen,
          recovery:d.recovery, failures:d.failures, last:d.last }
        return { id:d.id, state:'online', lastSeen:d.lastSeen, active:d.active,
          digest:builds[d.active].digest, price:(d.worker(...cases[0])/100).toFixed(2),
          failures:d.failures, last:d.last }
      })
    },
    act(id, op, incident) {
      const d = fleet.find(d => d.id === id)
      if (op === 'toggle') d.connected = !d.connected
      else if (!d.connected) throw Error()
      else if (op === 'resume') {
        if (!d.recovery || d.recovery.id !== incident) throw Error()
        const quote = load(builds[d.active])
        if (!cases.every(([q,u,off])=>quote(q,u,off)===Math.max(0,q*u-off))) throw Error()
        d.worker = quote
        d.recovery = null
      } else if (!d.worker) throw Error()
      else if (op === 'drill') crash(d)
      else if (op === 'repair') release(d,'repaired')
      else if (d.connected && op === 'replay') { release(d,'baseline'); release(d,'broken') }
    }
  }
}

function startConsole() {
  const $ = id => document.getElementById(id)
  const mode = document.documentElement.dataset.mode
  const demo = mode === 'demo', paired = mode === 'paired' || mode === 'recovery'
  const fleet = demo ? browserFleet(samples) : null
  let ko = navigator.language.startsWith('ko')
  let devices = [], selected = demo ? '02' : undefined, busy = false, error = '', updated
  const events = [], history = new Map(), restored = new Map()
  const t = (en, kr) => ko ? kr : en
  const clock = ms => ms ? new Date(ms).toTimeString().slice(0,8) : '—'
  const label = id => (paired ? t('Device ','기기 ') : t('Kiosk ','키오스크 ')) + id
  const state = key => ({
    online:t('Running','실행 중'), offline:t('Offline','연결 끊김'), idle:t('Idle','대기 중'),
    unavailable:t('Worker down','실행 중단'), waiting:t('Connecting','연결 중')
  })[key]
  function element(tag, text, cls) {
    const item = document.createElement(tag)
    item.textContent = text
    if (cls) item.className = cls
    return item
  }
  function words() {
    document.documentElement.lang = ko ? 'ko' : 'en'
    for (const node of document.querySelectorAll('[data-ko]')) {
      node.dataset.en ??= node.textContent
      node.textContent = ko ? node.dataset.ko : node.dataset.en
    }
    $('lang').textContent = ko ? 'English' : '한국어'
    $('filter').setAttribute('aria-label',t('Filter devices','기기 필터'))
    $('mode').textContent = demo ? t('Browser demo · simulated devices','웹 데모 · 가상 기기')
      : mode === 'recovery' ? t('Paired · recovery requested','페어링 · 복구 모드')
      : paired ? t('Paired devices · read only','페어링된 기기 · 읽기 전용') : t('Local sandbox · signed releases','로컬 실습 · 서명된 배포')
    $('intro').textContent = demo ? t('Try restoring Kiosk 02. A stopped worker can be recovered while its agent is online. These three kiosks are simulated.','가상 키오스크 02의 워커를 복구해 보세요. 현장 에이전트가 연결돼 있으면 멈춘 워커를 다시 실행할 수 있습니다.')
      : mode === 'recovery' ? t('Only opted-in devices can restore their last signed build after a worker stops.','복구를 허용한 기기에서만 워커 중단 후 마지막으로 검증한 모듈을 다시 실행합니다.')
      : paired ? t('Monitoring paired agents. This view cannot test, deploy or restart a device.','연결한 에이전트를 조회합니다. 여기서는 테스트, 배포, 재시작을 실행하지 않습니다.')
      : t('A temporary field agent runs on this computer. Actions use signed sample modules.','이 컴퓨터에서 임시 현장 에이전트를 실행합니다. 서명된 예제 모듈로 실습하세요.')
    $('scope').textContent = t('This tab · last 30 changes','현재 탭 · 최근 변경 30건')
    $('foot').textContent = t('2 s refresh · Last issue is historical. A disconnected agent must reconnect first.','2초마다 갱신 · 최근 오류는 과거 기록입니다. 연결이 끊긴 기기는 먼저 재연결하세요.')
  }
  function record(id, kind, value) {
    events.unshift({ id, kind, value, at:Date.now() })
    events.length = Math.min(30,events.length)
  }
  function ingest(items) {
    for (const d of items) {
      const prev = devices.find(p => p.id === d.id)
      if (!d.digest || d.digest !== restored.get(d.id)?.digest || d.active !== restored.get(d.id)?.revision)
        restored.delete(d.id)
      const reads = history.get(d.id) ?? []
      if (d.state !== 'waiting') {
        reads.push({ at:Date.now(), state:d.state })
        if (reads.length > 30) reads.shift()
        history.set(d.id, reads)
      }
      if (prev?.state !== d.state) record(d.id, 'state', d.state)
      if (d.active && (prev?.active !== d.active || prev?.digest !== d.digest))
        record(d.id,'active',d.active + (d.digest ? ' / '+d.digest.slice(0,8) : ''))
      if (d.last && d.last.kind !== 'stopped' && (prev?.failures !== d.failures || prev?.last?.revision !== d.last.revision))
        record(d.id,d.last.kind,d.last.revision)
    }
    devices = items
  }
  function paint() {
    const online = devices.filter(d => d.state === 'online').length
    const count = key => devices.filter(d => d.state === key).length
    $('connected').textContent = (online+count('idle')+count('unavailable'))+' / '+devices.length
    $('running').textContent = online
    $('down').textContent = count('offline')
    $('stopped').textContent = count('unavailable')
    $('sync').textContent = updated ? t('Updated ','갱신 ') + clock(updated) : t('Waiting for data','데이터 대기 중')
    $('pulse').className = updated && !error ? 'live' : ''
    $('warning').hidden = !error
    $('warning').textContent = error === 'action' ? t('Action unconfirmed. Check the latest reading before trying again.','작업 결과를 확인하지 못했습니다. 다시 시도하기 전에 최신 상태를 확인하세요.')
      : t('Dashboard connection lost. Retrying automatically.','대시보드 연결이 끊겼습니다. 자동으로 다시 연결합니다.')
    $('refresh').disabled = busy
    const filter = $('filter').value
    const shown = devices.filter(d => filter === 'all' || filter === d.state || (filter === 'errors' && d.last))
    const d = shown.find(item => item.id === selected) ?? shown[0]
    if (d?.id !== selected) $('hashbox').open = false
    selected = d?.id
    $('empty').hidden = !!d
    $('detail').hidden = $('history').hidden = !d
    const focus = document.activeElement?.dataset?.device
    const list = $('devices')
    const signature = JSON.stringify([ko,selected,shown.map(item=>[item.id,item.active,item.state])])
    if (list.dataset.signature !== signature) {
      list.dataset.signature = signature
      list.replaceChildren(...shown.map(item => {
        const b = element('button','','unit')
        b.dataset.device = item.id
        b.setAttribute('aria-pressed', String(item.id === selected))
        const name = element('span',label(item.id))
        name.append(element('em',item.active || t('No live build','실행 버전 없음')))
        const identity = element('span','','identity')
        identity.append(name)
        b.append(identity,element('span',state(item.state),'badge '+item.state))
        b.onclick = () => { selected = item.id; $('hashbox').open = false; paint() }
        return b
      }))
      if (focus) Array.from(list.children).find(b => b.dataset.device === focus)?.focus({ preventScroll:true })
    }
    if (d) {
      const reads = history.get(d.id) ?? []
      const hits = reads.filter(r => r.state !== 'offline').length
      $('historytitle').textContent = label(d.id) + t(' · Connection',' · 연결 기록')
      $('ratio').textContent = hits + '/' + reads.length + t(' connected',' 연결')
      $('bars').setAttribute('aria-label',$('historytitle').textContent + ' ' + $('ratio').textContent)
      $('bars').replaceChildren(...Array.from({length:30},(_,i)=>{
        const item = reads[i + reads.length - 30]
        const bar = element('i','',item ? (item.state==='offline' ? 'lost':'up') : '')
        if (item) bar.title = clock(item.at)+' · '+state(item.state)
        return bar
      }))
      $('name').textContent = label(d.id)
      $('state').className = 'badge '+d.state
      $('state').textContent = state(d.state)
      $('revision').textContent = d.active ? d.active + (d.digest ? ' / '+d.digest.slice(0,8) : '') : '—'
      $('price').textContent = d.price ? '$'+d.price : '—'
      $('seen').textContent = clock(d.lastSeen)
      $('issue').textContent = d.last ? (d.last.kind === 'stopped' ? t('Worker stopped','워커 중단') : d.last.kind === 'quote' ? t('Price mismatch','금액 불일치') : t('Agent error','에이전트 오류'))
        + (d.last.revision ? ' · '+d.last.revision : '') : '—'
      $('hashbox').hidden = !d.digest
      $('hash').textContent = d.digest ?? ''
      const receipt = restored.get(d.id)
      const candidate = d.recovery ?? receipt
      $('recovery').hidden = !candidate
      $('recovery').className = receipt ? 'done' : ''
      $('outcome').textContent = receipt ? t('Recovered · same build verified','복구 완료 · 동일 빌드 확인')
        : t('Worker stopped · last verified build','워커 중단 · 마지막 검증 빌드')
      $('target').textContent = candidate ? candidate.revision + ' / ' + candidate.digest.slice(0,8) : ''
      const repaired = d.active === 'repaired'
      const offline = d.state === 'offline'
      $('hint').textContent = offline ? t('No current reading. The active build and receipt are unknown.','현재 응답이 없어 실행 버전과 영수증을 확인할 수 없습니다.')
        : d.recovery ? t('Restore this build and check its price again. No new code will be installed.','이 모듈을 다시 실행하고 금액을 확인합니다. 새 코드를 설치하지 않습니다.')
        : receipt ? t('The active revision, full digest and $12.50 receipt match.','실행 버전과 전체 해시, 영수증 금액 12.50달러가 일치합니다.')
        : d.state === 'unavailable' ? t('Recovery is unavailable. Check the field process and recovery settings on both PCs.','복구 기능을 사용할 수 없습니다. 두 PC의 복구 설정과 현장 프로세스를 확인하세요.')
        : d.state !== 'online' ? t('No active worker reported.','실행 중인 워커가 확인되지 않았습니다.')
        : paired ? t('Latest issue shows journal history and may refer to a previous build.','최근 오류는 이전 버전에서 발생한 기록일 수 있습니다.')
        : repaired ? t('The repair is active. The price stays the same while the build ID changes.','수리 버전이 실행 중입니다. 금액은 같지만 빌드 ID가 바뀌었습니다.')
        : d.last?.kind === 'quote' ? t('The update added the discount. The baseline kept serving orders.','할인액을 더한 업데이트를 거부하고 기존 버전으로 주문을 처리했습니다.')
        : t('The baseline is running. Try a faulty update.','기존 버전이 실행 중입니다. 오류가 있는 업데이트를 시험하세요.')
      $('action').hidden = paired || d.state !== 'online'
      $('action').textContent = !repaired && d.last ? t('Apply repair','수리 버전 적용') : t('Replay failed update','업데이트 실패 재현')
      $('action').onclick = () => refresh(!repaired && d.last ? 'repair' : 'replay', d.id)
      $('drill').hidden = paired || d.state !== 'online'
      $('drill').onclick = () => refresh('drill',d.id)
      $('resume').hidden = !d.recovery
      $('resume').onclick = () => {
        if (paired && !confirm(t('Restore the last verified worker on ','마지막 검증 워커를 이 기기에서 복구할까요? ') + label(d.id) + ' / ' + d.recovery.revision)) return
        refresh('resume',d.id,d.recovery)
      }
      $('toggle').hidden = !demo
      $('toggle').textContent = offline ? t('Reconnect','다시 연결') : t('Disconnect','연결 끊기')
      $('toggle').onclick = () => refresh('toggle',d.id)
      $('resume').disabled = $('drill').disabled = $('toggle').disabled = $('action').disabled = busy
    }
    $('events').replaceChildren(...events.map(item => {
      const row = element('li','')
      const note = item.kind === 'state' ? state(item.value)
        : item.kind === 'restored' ? t('Recovery verified','복구 확인') + ' · ' + item.value
        : (item.kind === 'active' ? t('Active build','실행 버전') : item.kind === 'quote'
          ? t('Price mismatch recorded','금액 불일치 기록') : t('Agent error recorded','에이전트 오류 기록')) + (item.value ? ' · '+item.value : '')
      row.append(element('time',clock(item.at)),element('b',label(item.id)),element('span',note))
      return row
    }))
  }
  async function refresh(op, id, ticket) {
    if (busy) return
    busy = true
    if (op) $('refresh').disabled = $('resume').disabled = $('drill').disabled = $('toggle').disabled = $('action').disabled = true
    try {
      if (fleet) {
        if (op) fleet.act(id,op,ticket?.id)
        ingest(fleet.read())
      } else {
        const headers = { 'X-ShareS':'dashboard' }
        if (op) {
          if (ticket) { headers['X-Device'] = id; headers['X-Incident'] = ticket.id }
          const reply = await fetch('/'+op,{method:'POST',headers,signal:AbortSignal.timeout(20000)})
          if (!reply.ok) throw Error()
        }
        const reply = await fetch('/state',{headers:{'X-ShareS':'dashboard'},signal:AbortSignal.timeout(4000)})
        if (!reply.ok) throw Error()
        ingest(await reply.json())
      }
      if (ticket) {
        const current = devices.find(d => d.id === id)
        if (current?.active !== ticket.revision || current.digest !== ticket.digest || current.price !== '12.50') throw Error()
        restored.set(id,ticket)
        record(id,'restored',ticket.revision)
        $('filter').value = 'all'
        selected = id
      }
      if (op || error === 'connection') error = ''
      updated = Date.now()
    } catch {
      error = op ? 'action' : 'connection'
      if (!op) updated = null
      if (!op) ingest(devices.map(d => ({id:d.id, state:'offline',lastSeen:d.lastSeen})))
      else {
        restored.delete(id)
        devices = devices.map(d => d.id === id ? {id,state:'waiting',lastSeen:d.lastSeen} : d)
      }
    } finally {
      busy = false
      paint()
    }
  }
  $('lang').onclick = () => { ko = !ko; words(); paint() }
  $('filter').onchange = paint
  $('refresh').onclick = () => { error = ''; refresh() }
  words()
  refresh()
  setInterval(() => refresh(),2000)
}
startConsole()
