'use strict'
// The static site never contacts an agent. Only the localhost server sets a different mode.
function browserFleet(builds, now = () => performance.now()) {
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
    if (pass) {
      device.active = build
      device.worker = modules[build]
      if (device.policy) device.policy = { phase:'armed', attempts:device.policy.attempts, successes:device.policy.successes }
    }
    else {
      device.failures = Math.min(50,device.failures+1)
      const delta = (modules[build](...cases[0])-1250)/250
      device.last = { revision:build, kind:'quote', delta }
    }
  }
  let serial = 0
  function schedule(d) {
    if (!d.policy || !d.recovery) return
    d.started = now()
    d.policy = { ...d.policy, phase:d.started < d.nextAttempt ? 'held' : 'pending',
      reason:'drill', revision:d.active, digest:builds[d.active].digest }
  }
  function restore(d, id) {
    if (!d.recovery || d.recovery.id !== id || d.recovery.revision !== d.active
        || d.recovery.digest !== builds[d.active].digest) throw Error()
    const quote = load(builds[d.active])
    if (!cases.every(([q,u,off])=>quote(q,u,off)===Math.max(0,q*u-off))) throw Error()
    d.worker = quote
    d.recovery = null
  }
  function tick(d) {
    if (d.policy?.phase !== 'pending' || now()-d.started < 3000) return
    d.nextAttempt = now()+60000
    const policy = { ...d.policy, attempts:d.policy.attempts+1, elapsedMs:Math.round(now()-d.started) }
    try {
      restore(d,d.recovery.id)
      d.policy = { ...policy, phase:'verified', successes:policy.successes+1 }
    } catch {
      d.policy = { ...policy, phase:'failed' }
      d.nextAttempt = Infinity
    }
  }
  function crash(d) {
    d.worker = null
    d.recovery = { id:String(++serial), revision:d.active, digest:builds[d.active].digest }
    schedule(d)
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
        tick(d)
        if (!d.connected) return { id:d.id, state:'offline', lastSeen:d.lastSeen ?? null }
        d.lastSeen = Date.now()
        if (!d.worker) return { id:d.id, policy:d.policy, state:'unavailable', lastSeen:d.lastSeen,
          recovery:d.recovery, failures:d.failures, last:d.last }
        return { id:d.id, policy:d.policy, state:'online', lastSeen:d.lastSeen, active:d.active,
          digest:builds[d.active].digest, price:(d.worker(...cases[0])/100).toFixed(2),
          failures:d.failures, last:d.last }
      })
    },
    act(id, op, incident) {
      const d = fleet.find(d => d.id === id)
      if (op === 'toggle') d.connected = !d.connected
      else if (!d.connected) throw Error()
      else if (op === 'auto') {
        if (d.policy) d.policy = null
        else {
          d.policy = { phase:'armed', attempts:0, successes:0 }
          schedule(d)
        }
      } else if (op === 'resume') {
        restore(d,incident)
        if (d.policy) d.policy = { phase:'armed', attempts:d.policy.attempts, successes:d.policy.successes }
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
    $('intro').textContent = demo ? t('Enable auto-recovery on Kiosk 02. Compare the AI diagnosis with Kiosk 01 and its rejected update. All three devices are simulated.','가상 키오스크 02에서 자동 복구를 켜 보세요. 업데이트가 거부된 키오스크 01과 AI 분석 결과를 비교할 수 있습니다.')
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
      if (d.policy && (prev?.policy?.phase !== d.policy.phase || prev.policy.attempts !== d.policy.attempts))
        record(d.id,'policy',d.policy.phase)
      if (prev?.state !== d.state) record(d.id, 'state', d.state)
      if (d.active && (prev?.active !== d.active || prev?.digest !== d.digest))
        record(d.id,'active',d.active + (d.digest ? ' / '+d.digest.slice(0,8) : ''))
      if (d.last && d.last.kind !== 'stopped' && (prev?.failures !== d.failures || prev?.last?.revision !== d.last.revision))
        record(d.id,d.last.kind,d.last.revision)
    }
    devices = items
  }
  function phaseText(phase) {
    return ({
      armed:t('Auto-recovery on','자동 복구 켜짐'),pending:t('Automatic restart pending','자동 복구 대기 중'),
      held:t('Auto-recovery paused','자동 복구 보류'),verified:t('Auto-recovered · verified','자동 복구 완료 · 동일 빌드 확인'),
      failed:t('Recovery unconfirmed','자동 복구 미확인')
    })[phase]
  }
  function explain(d) {
    const p = d.policy
    $('policy').hidden = !p
    if (p) {
      $('policy').className = 'policy ' + p.phase
      $('phase').textContent = phaseText(p.phase)
      $('stats').textContent = t('Verified ','성공 ') + p.successes + ' / ' + p.attempts
      $('explain').textContent = ({
        armed:t('One attempt after 3 s. A repeat stop within 60 s requires review.','중단 3초 후 한 번 시도합니다. 60초 이내 재발하면 운영자가 확인해야 합니다.'),
        pending:t('The field agent will retry the verified build once after 3 s.','현장 에이전트가 중단 3초 후 검증된 모듈을 한 번 다시 실행합니다.'),
        held:t('Another stop occurred within 60 s. Review before restoring manually.','60초 이내에 다시 중단됐습니다. 원인을 확인한 뒤 수동으로 복구하세요.'),
        failed:t('The result could not be verified. Inspect the agent before continuing.','결과를 확인할 수 없습니다. 현장 에이전트를 점검하세요.'),
        verified:(p.elapsedMs/1000).toFixed(1) + t(' s to verify the revision, digest and $12.50 receipt.','초 만에 버전, 전체 해시, 12.50달러 영수증을 확인했습니다.')
      })[p.phase]
    }
    $('auto').hidden = !demo || d.state === 'offline'
    $('auto').textContent = p ? t('Turn off auto-recovery','자동 복구 끄기') : t('Enable auto-recovery','자동 복구 켜기')
    $('auto').className = p ? '' : 'primary'
    $('auto').setAttribute('aria-pressed',String(!!p))
    $('auto').onclick = () => refresh('auto',d.id)
    let prediction
    try { prediction = diagnose(d) } catch { prediction = 'unknown' }
    $('analysis').hidden = prediction === 'none'
    if (prediction === 'none') return
    const pricing = t('Replay a discounted order and check the pricing formula.','할인 주문을 재현해 계산식을 확인하세요.')
    const [cause,next] = ({
      exercise:[t('Test drill','실습용 워커 중단'),t('Compare the build and receipt before and after recovery.','복구 전후 모듈 해시와 영수증을 비교하세요.')],
      worker:[t('Worker process exited','워커 프로세스 종료'),t('Inspect the exit record and resource usage on the field PC.','현장 PC의 종료 기록과 자원 사용량을 살펴보세요.')],
      slow:[t('Unresponsive worker','워커 응답 지연'),t('Check CPU load and the last calculation.','CPU 부하와 마지막 계산을 확인하세요.')],
      repeat:[t('Repeated worker stops','워커 중단 반복'),t('Check for repeated drills or process exits before restarting.','실습 명령이나 프로세스 종료가 반복됐는지 확인하세요.')],
      verification:[t('Recovery check failed','복구 검증 실패'),t('Review signature, startup and pricing checks on site.','현장에서 서명, 실행 상태, 금액 검증 결과를 확인하세요.')],
      link:[t('Agent or connection unavailable','에이전트 또는 연결 문제'),t('Check power, the listener and pairing. Worker health is unknown.','전원, 에이전트와 페어링을 확인하세요. 워커 상태는 알 수 없습니다.')],
      sign:[t('Discount likely added','할인액을 더했을 가능성'),pricing],
      missing:[t('Discount likely skipped','할인 누락 가능성'),pricing],
      double:[t('Discount likely applied twice','할인 중복 적용 가능성'),pricing],
      pricing:[t('Pricing discrepancy','금액 계산 오류'),pricing],
      unknown:[t('Insufficient evidence','근거 부족'),t('Check the latest status and field journal before acting.','최신 상태와 현장 기록을 확인하세요.')]
    })[prediction]
    const signal = ({
      drill:t('Local drill recorded','현장 실습 명령 기록'),signal:t('Termination signal','종료 신호 감지'),
      timeout:t('Worker timed out','워커 응답 시간 초과'),error:t('Abnormal exit','비정상 종료'),exit:t('Process ended','프로세스 종료')
    })[p?.reason]
    const delta = d.last?.delta
    const evidence = d.state === 'offline' ? t('No fresh status','최신 응답 없음')
      : d.last?.kind === 'quote' && p?.phase !== 'failed'
        ? t('Past price check','이전 금액 검증') + (Number.isFinite(delta) ? t(' · error / discount ', ' · 오차 / 할인액 ') + delta.toFixed(2) : '')
        : [signal ?? (d.last?.kind === 'stopped' ? t('Worker stop recorded','워커 중단 기록') : null),state(d.state)].filter(Boolean).join(' · ')
    $('cause').textContent = label(d.id) + ' · ' + cause
    $('evidence').textContent = t('Evidence · ','관측 근거 · ') + evidence
    $('advice').textContent = next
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
    $('analysis').hidden = true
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
      explain(d)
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
      $('hint').hidden = ['pending','failed','verified'].includes(d.policy?.phase) || (d.policy?.phase === 'held' && !!d.recovery)
      $('hint').textContent = offline ? t('No current reading. The active build and receipt are unknown.','현재 응답이 없어 실행 버전과 영수증을 확인할 수 없습니다.')
        : d.policy?.phase === 'held' ? t('Manual restore needs permission at both ends. Check the field agent.','수동 복구에는 양쪽의 허용이 필요합니다. 현장 에이전트를 확인하세요.')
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
      $('resume').hidden = !d.recovery || d.policy?.phase === 'pending'
      $('resume').className = demo && !d.policy ? '' : 'primary'
      $('resume').onclick = () => {
        if (paired && !confirm(t('Restore the last verified worker on ','마지막 검증 워커를 이 기기에서 복구할까요? ') + label(d.id) + ' / ' + d.recovery.revision)) return
        refresh('resume',d.id,d.recovery)
      }
      $('toggle').hidden = !demo
      $('toggle').textContent = offline ? t('Reconnect','다시 연결') : t('Disconnect','연결 끊기')
      $('toggle').onclick = () => refresh('toggle',d.id)
      $('auto').disabled = $('resume').disabled = $('drill').disabled = $('toggle').disabled = $('action').disabled = busy
    }
    $('events').replaceChildren(...events.map(item => {
      const row = element('li','')
      const note = item.kind === 'state' ? state(item.value)
        : item.kind === 'policy' ? phaseText(item.value)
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
    if (op) $('refresh').disabled = $('auto').disabled = $('resume').disabled = $('drill').disabled = $('toggle').disabled = $('action').disabled = true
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
