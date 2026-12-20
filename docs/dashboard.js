'use strict'
// The static site never contacts an agent. Only the localhost server sets a different mode.
function browserFleet(builds) {
  const modules = {}
  for (const [name, item] of Object.entries(builds)) {
    const bytes = Uint8Array.from(atob(item.wasm), c => c.charCodeAt(0))
    modules[name] = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.quote
  }
  const cases = [[2,750,250],[2,120,350],[3,199,50],[2,750,0]]
  const fleet = ['01','02','03'].map(id => ({ id, connected:true, active:'baseline', failures:0, last:null }))
  function release(device, build) {
    const pass = cases.every(([q,u,d]) => modules[build](q,u,d) === Math.max(0,q*u-d))
    if (pass) device.active = build
    else {
      device.failures = Math.min(50,device.failures+1)
      device.last = { revision:build, kind:'quote' }
    }
  }
  release(fleet[0],'broken')
  release(fleet[1],'repaired')
  fleet[2].connected = false
  return {
    read() {
      return fleet.map(d => {
        if (!d.connected) return { id:d.id, state:'offline', lastSeen:d.lastSeen ?? null }
        d.lastSeen = Date.now()
        return { id:d.id, state:'online', lastSeen:d.lastSeen, active:d.active,
          digest:builds[d.active].digest, price:(modules[d.active](...cases[0])/100).toFixed(2),
          failures:d.failures, last:d.last }
      })
    },
    act(id, op) {
      const d = fleet.find(d => d.id === id)
      if (op === 'toggle') d.connected = !d.connected
      else if (d.connected && op === 'repair') release(d,'repaired')
      else if (d.connected && op === 'replay') { release(d,'baseline'); release(d,'broken') }
    }
  }
}

function startConsole() {
  const $ = id => document.getElementById(id)
  const mode = document.documentElement.dataset.mode
  const demo = mode === 'demo', paired = mode === 'paired'
  const fleet = demo ? browserFleet(samples) : null
  let ko = navigator.language.startsWith('ko')
  let devices = [], selected, busy = false, error = '', updated
  const events = [], history = new Map()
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
      : paired ? t('Paired devices · read only','페어링된 기기 · 읽기 전용') : t('Local sandbox · signed releases','로컬 실습 · 서명된 배포')
    $('intro').textContent = demo ? t('Three simulated kiosks run bundled WebAssembly. Try a repair or disconnect a kiosk.','가상 키오스크 3대에서 예제 WebAssembly를 실행합니다. 수리하거나 연결을 끊어 보세요.')
      : paired ? t('Monitoring paired agents. This view cannot test, deploy or restart a device.','연결한 에이전트를 조회합니다. 여기서는 테스트, 배포, 재시작을 실행하지 않습니다.')
      : t('A temporary field agent runs on this computer. Actions use signed sample modules.','이 컴퓨터에서 임시 현장 에이전트를 실행합니다. 서명된 예제 모듈로 실습하세요.')
    $('scope').textContent = t('This tab · last 30 changes','현재 탭 · 최근 변경 30건')
    $('foot').textContent = t('2 s refresh · Journal counts cover reachable agents only, up to 50 entries each.','2초마다 갱신 · 오류 기록은 조회 가능한 기기별 최대 50건입니다.')
  }
  function record(id, kind, value) {
    events.unshift({ id, kind, value, at:Date.now() })
    events.length = Math.min(30,events.length)
  }
  function ingest(items) {
    for (const d of items) {
      const prev = devices.find(p => p.id === d.id)
      const reads = history.get(d.id) ?? []
      if (d.state !== 'waiting') {
        reads.push({ at:Date.now(), state:d.state })
        if (reads.length > 30) reads.shift()
        history.set(d.id, reads)
      }
      if (prev?.state !== d.state) record(d.id, 'state', d.state)
      if (d.active && (prev?.active !== d.active || prev?.digest !== d.digest))
        record(d.id,'active',d.active + (d.digest ? ' / '+d.digest.slice(0,8) : ''))
      if (d.last && (prev?.failures !== d.failures || prev?.last?.revision !== d.last.revision))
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
    $('failures').textContent = devices.some(d => d.failures != null)
      ? devices.reduce((sum,d) => sum+(d.failures || 0),0) : '—'
    $('sync').textContent = updated ? t('Updated ','갱신 ') + clock(updated) : t('Waiting for data','데이터 대기 중')
    $('pulse').className = updated && !error ? 'live' : ''
    $('warning').hidden = !error
    $('warning').textContent = error === 'action' ? t('Could not complete the sample action. Check the active build.','실습 작업을 완료하지 못했습니다. 실행 버전을 확인하세요.')
      : t('Dashboard connection lost. Retrying automatically.','대시보드 연결이 끊겼습니다. 자동으로 다시 연결합니다.')
    $('refresh').disabled = busy
    const filter = $('filter').value
    const shown = devices.filter(d => filter === 'all' || filter === d.state || (filter === 'errors' && d.failures))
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
      $('issue').textContent = d.last ? (d.last.kind === 'quote' ? t('Price mismatch','금액 불일치') : t('Agent error','에이전트 오류'))
        + (d.last.revision ? ' · '+d.last.revision : '') : '—'
      $('hashbox').hidden = !d.digest
      $('hash').textContent = d.digest ?? ''
      const repaired = d.active === 'repaired'
      const offline = d.state === 'offline'
      $('hint').textContent = offline ? t('No current reading. The active build and receipt are unknown.','현재 응답이 없어 실행 버전과 영수증을 확인할 수 없습니다.')
        : d.state !== 'online' ? t('No active worker reported.','실행 중인 워커가 확인되지 않았습니다.')
        : paired ? t('Latest issue shows journal history and may refer to a previous build.','최근 오류는 이전 버전에서 발생한 기록일 수 있습니다.')
        : repaired ? t('The repair is active. The price stays the same while the build ID changes.','수리 버전이 실행 중입니다. 금액은 같지만 빌드 ID가 바뀌었습니다.')
        : d.last ? t('The update added the discount. The baseline kept serving orders.','할인액을 더한 업데이트를 거부하고 기존 버전으로 주문을 처리했습니다.')
        : t('The baseline is running. Try a faulty update.','기존 버전이 실행 중입니다. 오류가 있는 업데이트를 시험하세요.')
      $('action').hidden = paired || d.state !== 'online'
      $('action').textContent = !repaired && d.last ? t('Apply repair','수리 버전 적용') : t('Replay failed update','업데이트 실패 재현')
      $('action').onclick = () => refresh(!repaired && d.last ? 'repair' : 'replay', d.id)
      $('toggle').hidden = !demo
      $('toggle').textContent = offline ? t('Reconnect','다시 연결') : t('Disconnect','연결 끊기')
      $('toggle').onclick = () => refresh('toggle',d.id)
      $('toggle').disabled = $('action').disabled = busy
    }
    $('events').replaceChildren(...events.map(item => {
      const row = element('li','')
      const note = item.kind === 'state' ? state(item.value)
        : (item.kind === 'active' ? t('Active build','실행 버전') : item.kind === 'quote'
          ? t('Price mismatch recorded','금액 불일치 기록') : t('Agent error recorded','에이전트 오류 기록')) + (item.value ? ' · '+item.value : '')
      row.append(element('time',clock(item.at)),element('b',label(item.id)),element('span',note))
      return row
    }))
  }
  async function refresh(op, id) {
    if (busy) return
    busy = true
    if (op) $('refresh').disabled = $('toggle').disabled = $('action').disabled = true
    try {
      if (fleet) {
        if (op) fleet.act(id,op)
        ingest(fleet.read())
      } else {
        const headers = { 'X-ShareS':'dashboard' }
        if (op) {
          const reply = await fetch('/'+op,{method:'POST',headers,signal:AbortSignal.timeout(8000)})
          if (!reply.ok) throw Error()
        }
        const reply = await fetch('/state',{headers,signal:AbortSignal.timeout(4000)})
        if (!reply.ok) throw Error()
        ingest(await reply.json())
      }
      error = ''
      updated = Date.now()
    } catch {
      error = op ? 'action' : 'connection'
      ingest(devices.map(d => ({id:d.id, state:'offline',lastSeen:d.lastSeen})))
    } finally {
      busy = false
      paint()
    }
  }
  $('lang').onclick = () => { ko = !ko; words(); paint() }
  $('filter').onchange = paint
  $('refresh').onclick = () => refresh()
  words()
  refresh()
  setInterval(() => refresh(),2000)
}
startConsole()
