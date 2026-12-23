import { incidentBook, track, recommend, report, reportCsv, formatAlert } from './fleet.js?v=180'
'use strict'
// The static site never contacts an agent. Only a ShareS server sets a different mode.
function demoResources(i,ms) {
  const x=ms/4000+i
  return {cpu:Math.round(23+i*6+12*Math.sin(x)+4*Math.cos(x*3)),
    memory:Math.round(48+i*7+5*Math.sin(x/2)+2*Math.cos(x)),disk:66+i*4}
}
function browserFleet(builds, now = () => globalThis.performance?.now() ?? Date.now()) {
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
  const jobs=[]
  function record(d,change) {
    const row={at:Date.now(),revision:d.active,digest:builds[d.active].digest,change}
    d.versions=[row,...(d.versions || [])].slice(0,100)
  }
  const actions = []
  function log(action,target,result,info={}) {
    actions.unshift({actor:'demo',at:Date.now(),action,target,result,...info})
    actions.length = Math.min(1000,actions.length)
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
  for (const d of fleet) {
    d.site=d.id==='03' ? 'South':'North'
    release(d,'baseline')
    record(d,'deploy')
  }
  release(fleet[0],'broken')
  release(fleet[1],'repaired')
  record(fleet[1],'deploy')
  crash(fleet[1])
  fleet[2].connected = false
  return {
    plan(request) {
      if (!request) return jobs.slice()
      const {action,ids,site,at,items}=request
      if (action==='cancel') {
        const job=jobs.find(j=>j.id===request.id && j.state==='pending')
        if (!job) throw Error()
        job.state='cancelled'
        log(action,job.site,'ok',{batch:job.id})
      } else if (typeof site!=='string' || !/^[\p{L}\p{N} ._-]{1,36}$/u.test(site) || site.trim()!==site) throw Error()
      else if (action==='move') {
        if (!ids.length || ids.some(id=>!fleet.some(d=>d.id===id))) throw Error()
        for (const d of fleet) if (ids.includes(d.id)) d.site=site
        log(action,site,'ok')
      } else if (action==='schedule') {
        if (!items.length || !Number.isFinite(at) || at<=Date.now() || at>Date.now()+30*86400000 ||
            items.some(i=>!fleet.some(d=>i.id===d.id && d.site===site && d.worker && d.connected && i.from===d.active &&
              i.previous===builds[d.active].digest && i.target==='repaired' && i.digest===builds.repaired.digest))) throw Error()
        const id=String(++serial)
        jobs.unshift({id,at,site,items,state:'pending',actor:'demo'})
        log(action,site,'ok',{batch:id})
      } else throw Error()
      return jobs.slice()
    },
    restart(id) {
      const d=fleet.find(d=>d.id===id)
      if (!d?.worker || !d.connected) throw Error()
      modules[d.active]=load(builds[d.active])
      release(d,d.active)
      record(d,'restart')
      log('restart',id,'verified')
    },
    audit:()=>actions.slice(),
    enroll({name,site,code}) {
      const valid = s=>/^[\p{L}\p{N} ._-]{1,36}$/u.test(s) && s.trim()===s
      if (fleet.length!==3 || code!=='DEMO-04' || !valid(name) || !valid(site)) throw Error()
      const d = {id:'04',connected:true,failures:0,last:null,name,site}
      release(d,'baseline')
      record(d,'deploy')
      fleet.push(d)
      log("enroll",d.id,"ok")
      return {id:d.id}
    },
    deploy({id,from,previous,target,digest},action='deploy',batch) {
      const d = fleet.find(item=>item.id===id)
      if (!d?.connected || !d.worker || from!==d.active || previous!==builds[d.active].digest ||
          target!==(action==='rollback' ? d.prior : 'repaired') || !builds[target] ||
          digest!==builds[target].digest || previous===digest) throw Error()
      d.prior = action==='rollback' ? null : d.active
      release(d,target)
      if (d.active!==target || d.worker(...cases[0])!==1250) throw Error()
      record(d,action)
      log(action,id,'verified',{batch,revision:target,digest})
      d.attempt = {action,result:'verified',revision:target,at:Date.now(),actor:'demo',digest}
    },
    read() {
      for (const job of jobs) if (job.state==='pending' && Date.now()>=job.at) {
        if (Date.now()-job.at>300000) job.state='expired'
        else {
          job.results=job.items.map(item=>{
            const id=item.id
            try {
              if (fleet.find(d=>d.id===id)?.site!==job.site) throw Error()
              this.deploy(item,'deploy',job.id)
              return {id,result:'verified'}
            } catch {return {id,result:'stale'}}
          })
          job.state=job.results.every(r=>r.result==='verified') ? 'verified':'review'
        }
        log('schedule',job.site,job.state,{batch:job.id})
      }
      return fleet.map(d => {
        tick(d)
        if (!d.connected) return { id:d.id, state:'offline', lastSeen:d.lastSeen ?? null }
        d.lastSeen = Date.now()
        if (!d.worker) return { id:d.id, policy:d.policy, state:'unavailable', lastSeen:d.lastSeen,
          recovery:d.recovery, failures:d.failures, last:d.last }
        return { id:d.id, policy:d.policy, state:'online', lastSeen:d.lastSeen, active:d.active,
          digest:builds[d.active].digest, price:(d.worker(...cases[0])/100).toFixed(2),
          failures:d.failures, last:d.last }
      }).map((d,i)=>({...d,
        resources:d.state==='offline' ? null : demoResources(i,now()),
        prior:d.active && fleet[i].prior ? {revision:fleet[i].prior,digest:builds[fleet[i].prior].digest} : null,
        routed:d.id==='01',versions:fleet[i].versions,name:fleet[i].name,site:fleet[i].site,attempt:fleet[i].attempt,
        update:{revision:'repaired',digest:builds.repaired.digest}}))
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
        log('resume',id,'verified')
        if (d.policy) d.policy = { phase:'armed', attempts:d.policy.attempts, successes:d.policy.successes }
      } else if (!d.worker) throw Error()
      else if (op === 'drill') crash(d)
      else if (op === 'repair') {d.prior=d.active; release(d,'repaired')}
      else if (d.connected && op === 'replay') { d.prior=null; release(d,'baseline'); release(d,'broken') }
    }
  }
}

// Runs only in the public simulation. Does not read local settings or call the center.
function guidedPilot(fleet,clock=Date.now) {
  let job, restarted=false, finished=false
  function view(d) {
    const receipt=d?.state==='online' && d.price==='12.50'
    if (!receipt || d.id!=='01' || !d.update) return 'changed'
    if (finished) return d.digest===job.previous && d.active===job.from ? 'done':'changed'
    if (!job) return d.active==='baseline' ? 'start':'changed'
    const plan=fleet.plan().find(p=>p.id===job.id)
    if (plan?.state==='pending') return 'pending'
    if (plan?.state!=='verified' || d.active!==job.target || d.digest!==job.digest ||
        d.prior?.digest!==job.previous || d.prior.revision!==job.from) return 'changed'
    if (!restarted) return 'restart'
    return d.versions[0]?.change==='restart' && d.versions[0].digest===job.digest ? 'rollback':'changed'
  }
  function act(step) {
    const d=fleet.read().find(row=>row.id==='01')
    if (step!==view(d)) return
    if (step==='start') {
      const item={id:d.id,from:d.active,previous:d.digest,target:d.update.revision,digest:d.update.digest}
      const [plan]=fleet.plan({action:'schedule',site:d.site,at:clock()+20000,items:[item]})
      job={...item,id:plan.id,at:plan.at}
    } else if (step==='pending') {
      fleet.plan({action:'cancel',id:job.id})
      job=null
    } else if (step==='restart') {
      fleet.restart(d.id)
      restarted=true
    } else if (step==='rollback') {
      fleet.deploy({id:d.id,from:d.active,previous:d.digest,target:job.from,digest:job.previous},'rollback')
      finished=true
    }
  }
  return {view,act,remaining:()=>Math.max(0,Math.ceil((job.at-clock())/1000))}
}


function startConsole() {
  const $ = id => document.getElementById(id)
  const mode = document.documentElement.dataset.mode
  const demo = mode === 'demo', center = mode === 'center', paired = center || mode === 'paired' || mode === 'recovery'
  const fleet = demo ? browserFleet(samples) : null
  let ko = navigator.language.startsWith('ko')
  const books = new Map(), storageKey = 'shares-demo-incidents-v6'
  let disk = true
  if (demo) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}')
      for (const id of ['01','02','03']) books.set(id,incidentBook(saved[id]))
    } catch { disk = false }
  }
  const pending = new Set()
  let devices = [], selected = demo ? '02' : undefined, busy = false, error = '', updated
  const events = [], history = new Map(), restored = new Map()
  const t = (en, kr) => ko ? kr : en
  const clock = ms => ms ? new Date(ms).toTimeString().slice(0,8) : '—'
  const label = id => devices.find(d=>d.id===id)?.name || (paired ? t('Device ','기기 ') : t('Kiosk ','키오스크 ')) + id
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
  const access = consoleAccess($,t,demo,begin,paint)
  const deskPanel=browserDesk({$,t,demo,center,access})
  const screens=screenWall({$,t,demo,center,access,label,element})
  const programs=programPanel({$,t,demo,center,access,label,element,clock})
  const highlight=()=>{
    for (const a of document.querySelectorAll('.rail a,.mobileTabs a')) {
      if (a.hash===(location.hash || '#workspace')) a.setAttribute('aria-current','location')
      else a.removeAttribute('aria-current')
    }
  }
  window.addEventListener('hashchange',highlight)
  highlight()
  const management = centerControls({$,t,access,fleet,enabled:center || demo,pending,label,refresh,download,
    select(id) {
      $('site').value = ''
      $('search').value = ''
      $('filter').value = 'all'
      selected = id
    }})
  let dark=matchMedia('(prefers-color-scheme: dark)').matches
  try {
    const saved=localStorage.getItem('shares-theme')
    if (saved) dark=saved==='dark'
  } catch {}
  const theme=()=>{
    document.documentElement.dataset.theme=dark?'dark':'light'
    const action=dark?t('Light mode','라이트 모드'):t('Dark mode','다크 모드')
    $('theme').setAttribute('aria-label',action)
    $('theme').title=action
    $('theme').querySelector('span').textContent=action
    $('theme').querySelector('path').setAttribute('d',dark?
      'M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z':
      'M21 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10Z')
  }
  $('theme').onclick=()=>{
    dark=!dark
    theme()
    try { localStorage.setItem('shares-theme',dark?'dark':'light') } catch {}
  }
  function words() {
    theme()
    document.documentElement.lang = ko ? 'ko' : 'en'
    for (const node of document.querySelectorAll('[data-ko]')) {
      node.dataset.en ??= node.textContent
      node.textContent = ko ? node.dataset.ko : node.dataset.en
    }
    access.words()
    $('lang').textContent = ko ? 'English' : '한국어'
    for (const [id,en,kr] of [['site','Site','지점'],['which','Device history','이력 조회 기기'],['what','Event type','이벤트 유형'],['search','Search devices','기기 검색']])
      $(id).setAttribute('aria-label',t(en,kr))
    $('search').placeholder = t('Name or device ID','기기 이름 또는 ID')
    $('filter').setAttribute('aria-label',t('Filter devices','기기 필터'))
    $('mode').textContent = demo ? t('Browser demo · simulated devices','웹 데모 · 가상 기기')
      : center ? t('Management server · private fleet','중앙 관리 서버 · 사설망')
      : mode === 'recovery' ? t('Paired · recovery requested','페어링 · 복구 모드')
      : paired ? t('Paired devices · read only','페어링된 기기 · 읽기 전용') : t('Local sandbox · signed releases','로컬 실습 · 서명된 배포')
    $('intro').textContent = demo ? t('Simulated devices only. No external connections or messages.','가상 기기로만 실습하며 외부 기기 연결과 메시지 전송은 없습니다.')
      : center ? t('Updates require host approval and an administrator.','호스트에서 허용한 기기에 관리자만 업데이트를 적용할 수 있습니다.')
      : mode === 'recovery' ? t('Only opted-in devices can restore their last signed build after a worker stops.','복구를 허용한 기기에서만 워커 중단 후 마지막으로 검증한 모듈을 다시 실행합니다.')
      : paired ? t('Monitoring paired agents. This view cannot test, deploy or restart a device.','연결한 에이전트를 조회합니다. 여기서는 테스트, 배포, 재시작을 실행하지 않습니다.')
      : t('These temporary agents run signed sample modules on this computer.','이 컴퓨터에서 임시 현장 에이전트와 서명된 예제 모듈로 실습합니다.')
    $('scope').textContent = t('This tab · last 30 changes','현재 탭 · 최근 변경 30건')
    $('foot').textContent = t('2 s refresh · Last issue is historical. A disconnected agent must reconnect first.','2초마다 갱신 · 최근 오류는 과거 기록입니다. 연결이 끊긴 기기는 먼저 재연결하세요.')
  }
  function record(id, kind, value) {
    events.unshift({ id, kind, value, at:Date.now() })
    events.length = Math.min(30,events.length)
  }
  function ingest(items) {
    let changed = false
    for (const d of items) {
      if (demo) {
        const book = books.get(d.id) ?? incidentBook()
        books.set(d.id,book)
        const prior = book.phase
        const changes = track(book,d,Date.now(),'preview')
        changed ||= changes.length > 0 || book.phase !== prior
        d.site ??= d.id === '03' ? 'South' : 'North'
        d.events = book.events
      }
      const prev = devices.find(p => p.id === d.id)
      if (!d.digest || d.digest !== restored.get(d.id)?.digest || d.active !== restored.get(d.id)?.revision)
        restored.delete(d.id)
      const reads = history.get(d.id) ?? []
      if (demo && !reads.length && d.resources && ['01','02'].includes(d.id)) {
        const time=Date.now()
        for (let i=29;i>=1;i--) {
          const at=time-i*2000
          reads.push({at,state:'online',resources:demoResources(Number(d.id)-1,performance.now()-i*2000)})
        }
      }
      if (d.state !== 'waiting') {
        reads.push({ at:Date.now(), state:d.state, resources:d.resources })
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
    if (demo && disk && changed) {
      try { localStorage.setItem(storageKey,JSON.stringify(Object.fromEntries(books))) }
      catch { disk = false }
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
    const { plan, check, recent } = recommend(access.readOnly() ? {...d,recovery:null} : d,prediction,d.events ?? [],Date.now())
    $('plan').hidden = d.state === 'waiting'
    $('frequency').textContent = t('1 h · '+recent+' stops','최근 1시간 · 중단 '+recent+'건')
    $('step').textContent = ({
      contact:t('Check power and the paired agent on site. Restore connectivity before any worker action.','현장 전원과 에이전트를 확인하고 먼저 연결을 복구하세요.'),
      wait:t('Let the current attempt finish. Avoid a second restart.','진행 중인 시도를 기다리세요. 중복 재시작은 피하세요.'),
      empty:t('Confirm the agent restarted, then arrange an approved signed deployment.','에이전트 재시작 여부를 확인하고 승인된 서명 모듈을 배포하세요.'),
      inspect:t('Pause retries. Review field logs and recovery permissions with the operator.','재시도를 중단하고 현장 담당자와 로그 및 복구 권한을 확인하세요.'),
      escalate:t('Pause restarts. Check repeated exits with the site operator before a manual restore.','반복 재시작을 멈추고 현장 담당자와 종료 원인을 점검한 뒤 수동 복구를 검토하세요.'),
      load:t('Check CPU load and isolate the slow pricing case before another attempt.','CPU 부하를 확인하고 지연된 계산을 분리해 검증한 뒤 재시도를 검토하세요.'),
      restore:t('Review the last verified build, then restore the stopped worker once.','마지막 검증 빌드를 확인하고 중단된 워커를 한 번 복구하세요.'),
      subtract:t('Keep the running build. Check whether the rejected formula added the discount instead of subtracting it.','현재 빌드를 유지하고 거부된 계산식에서 할인액을 빼야 할 곳에 더했는지 검토하세요.'),
      once:t('Keep the running build. Remove duplicate discount handling in a test build.','현재 빌드를 유지하고 테스트 빌드에서 할인 중복 처리를 제거하세요.'),
      formula:t('Keep the running build. Reproduce the discount mismatch before proposing a patch.','현재 빌드를 유지하고 할인 오류를 재현한 뒤 수정안을 검토하세요.'),
      watch:t('Keep the worker running and examine recurring stops before further changes.','워커를 유지하고 추가 변경 전에 반복 중단 원인을 조사하세요.'),
      monitor:t('Keep the running worker and monitor for another stop.','실행 중인 워커를 유지하고 장애 재발을 관찰하세요.')
    })[plan]
    $('verify').textContent = t('Verify · ','확인 · ') + ({
      fresh:t('Get a fresh status from the correct device.','대상 기기의 새 응답을 확인하세요.'),
      receipt:t('Compare the full digest and $12.50 receipt.','전체 해시와 12.50달러 영수증을 비교하세요.'),
      stable:t('Check that the next readings stay healthy.','다음 조회에서도 정상 상태가 유지되는지 확인하세요.'),
      signature:t('Check the signature and pricing tests on site.','현장에서 서명과 금액 테스트 결과를 확인하세요.'),
      discount:t('Replay discounted and zero-discount orders.','할인 주문과 할인 없는 주문을 모두 재현하세요.')
    })[check]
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
  const guide=demo && new URLSearchParams(location.search).get('pilot')==='1' && guidedPilot(fleet)
  function paintGuide() {
    $('pilotLink').hidden=!demo || !!guide
    if (!guide) return
    $('pilotGuide').hidden=false
    const kiosk=devices.find(row=>row.id==='01')
    const step=guide.view(kiosk)
    const labels={
      start:[0,t('Can you undo a kiosk update after a restart?','재시작 후에도 업데이트를 되돌릴 수 있을까요?'),
        t('Schedule a sample update for Kiosk 01. Watch the build ID while the receipt stays at $12.50.','01번에 예제 업데이트를 예약하세요. 영수증이 12.50달러로 유지되는 동안 버전 식별자가 바뀝니다.'),
        t('Schedule in 20s','20초 뒤 업데이트')],
      pending:[0,t('Update scheduled','업데이트 예약됨'),
        t('Keep this tab open. Seconds left · ','탭을 열어 두세요. 남은 시간(초) · ')+(step==='pending' ? guide.remaining() : ''),
        t('Cancel schedule','예약 취소')],
      restart:[1,t('The build changed. The price stayed the same.','가격은 그대로이고 버전이 바뀌었습니다.'),
        t('Restart the simulated kiosk and check whether its build ID survives.','가상 기기를 재시작하고 버전 식별자가 유지되는지 확인하세요.'),
        t('Simulate restart','재시작 실습')],
      rollback:[2,t('The repaired build survived the restart.','재시작 후에도 수정 버전이 유지됐습니다.'),
        t('Restore the previous module and compare the ID with the original.','직전 모듈을 복원하고 처음 기록한 식별자와 비교하세요.'),
        t('Roll back to baseline','기준 버전으로 복원')],
      done:[3,t('Original build restored','기준 버전 복원 완료'),
        t('The original ID matches. What evidence would you need before trying this on a spare PC?','처음과 식별자가 일치합니다. 테스트 PC에서 실행하기 전에 무엇을 더 확인하고 싶으세요?')],
      changed:[0,t('Kiosk 01 changed','01번 상태가 바뀌었습니다'),
        t('Reload this demo to start again with the original sample.','데모를 새로 고쳐 초기 상태에서 다시 시작하세요.')]
    }
    const [index,title,note,button]=labels[step]
    $('pilotTitle').textContent=title
    $('pilotNote').textContent=access.admin() ? note : t('Select Administrator to continue the demo.','관리자 역할로 전환하면 계속할 수 있습니다.')
    $('pilotId').textContent='01 / '+(kiosk?.active || '—')+' · '+(kiosk?.digest?.slice(0,10) || '—')+' / '+(kiosk?.price ? '$'+kiosk.price : '—')
    $('pilotGo').hidden=!button || !access.admin()
    $('pilotGo').textContent=button || ''
    $('pilotGo').onclick=()=>{
      if (!access.admin()) return
      try {
        guide.act(step)
        selected='01'
        $('site').value=$('search').value=''
        $('filter').value='all'
        void refresh()
      } catch { $('pilotNote').textContent=t('Check the current build and retry.','실행 버전을 확인한 뒤 다시 시도하세요.') }
    }
    $('pilotReset').hidden=step!=='changed' && step!=='done'
    $('pilotReset').onclick=()=>location.reload()
    for (const [i,node] of [...$('pilotSteps').children].entries()) {
      node.className=i<index ? 'complete' : i===index ? 'next':''
      if (i===index) node.setAttribute('aria-current','step')
      else node.removeAttribute('aria-current')
    }
  }

  function paint() {
    paintGuide()
    deskPanel.render()
    screens.render(devices,error==='connection')
    programs.render(devices,error==='connection')
    const online = devices.filter(d => d.state === 'online').length
    const count = key => devices.filter(d => d.state === key).length
    $('connected').textContent = (online+count('idle')+count('unavailable'))+' / '+devices.length
    $('running').textContent = online
    $('down').textContent = count('offline')
    $('stopped').textContent = count('unavailable')
    $('sync').textContent = updated ? t('Updated ','갱신 ') + clock(updated) : t('Waiting for data','데이터 대기 중')
    $('pulse').className = updated && !error ? 'live' : ''
    $('warning').hidden = !error
    $('warning').textContent = error === 'action' ? [...failures].map(label).join(', ') + ' · ' + t('Action unconfirmed. Check the latest reading before trying again.','작업 결과를 확인하지 못했습니다. 다시 시도하기 전에 최신 상태를 확인하세요.')
      : t('Dashboard connection lost. Retrying automatically.','대시보드 연결이 끊겼습니다. 자동으로 다시 연결합니다.')
    $('refresh').disabled = busy
    renderIncidents()
    renderReport()
    const filter = $('filter').value
    const query = $('search').value.trim().toLowerCase()
    const shown = devices.filter(d => ($('site').value === '' || d.site === $('site').value)
      && [label(d.id),d.id].some(v=>v.toLowerCase().includes(query))
      && (filter === 'all' || filter === d.state || (filter === 'errors' && d.last)))
    const d = shown.find(item => item.id === selected) ?? shown[0]
    if (d?.id !== selected) $('hashbox').open = false
    selected = d?.id
    management.render(d,devices,error==='connection')
    $('empty').hidden = !!d
    $('analysis').hidden = true
    $('detail').hidden = $('history').hidden = !d
    const focus = document.activeElement?.dataset?.device
    const list = $('devices')
    const signature = JSON.stringify([ko,selected,shown.map(item=>[item.id,item.active,item.state,item.name,item.site])])
    if (list.dataset.signature !== signature) {
      list.dataset.signature = signature
      list.replaceChildren(...shown.map(item => {
        const b = element('button','','unit')
        b.dataset.device = item.id
        b.setAttribute('aria-pressed', String(item.id === selected))
        const name = element('span',label(item.id))
        name.append(element('em',[item.site,item.active || t('No live build','실행 버전 없음')].filter(Boolean).join(' · ')))
        const identity = element('span','','identity')
        identity.append(name)
        b.append(identity,element('span',state(item.state),'badge '+item.state))
        b.onclick = () => {
          selected = item.id
          $('hashbox').open = false
          paint()
          if (matchMedia('(max-width:870px)').matches) $('detail').scrollIntoView({block:'start'})
        }
        return b
      }))
      if (matchMedia('(max-width:870px)').matches) {
        const active = list.querySelector('[aria-pressed="true"]')
        if (active) list.scrollLeft += active.getBoundingClientRect().left-list.getBoundingClientRect().left-4
      }
      if (focus) Array.from(list.children).find(b => b.dataset.device === focus)?.focus({ preventScroll:true })
    }
    if (d) {
      explain(d)
      const reads = history.get(d.id) ?? []
      for (const key of ['cpu','memory','disk']) drawTrend($(key+'Trend'),reads,key)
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
      $('name').textContent = label(d.id) + (d.name ? ' · '+d.id : '')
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
      $('hint').hidden = d.policy?.phase === 'pending' || d.policy?.phase === 'failed' || d.policy?.phase === 'verified' || (d.policy?.phase === 'held' && !!d.recovery)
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
      if (access.readOnly()) {
        for (const id of ['auto','action','resume','drill','toggle']) $(id).hidden = true
        $('hint').hidden = false
        $('hint').textContent = t('Viewer access · monitoring and reports only.','조회자 권한 · 상태 확인과 리포트 조회만 가능합니다.')
      }
      $('auto').disabled = $('resume').disabled = $('drill').disabled = $('toggle').disabled = $('action').disabled = pending.has(d.id) || error === 'connection'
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
  function choices(id, entries) {
    const select = $(id), signature = JSON.stringify(entries)
    if (signature === select.dataset.entries) return
    const prev = select.value
    select.dataset.entries = signature
    select.replaceChildren(...entries.map(([v,name]) => {
      const option = element('option',name)
      option.value = v
      return option
    }))
    if (entries.some(([v])=>v===prev)) select.value = prev
  }
  let visibleEvents = []
  function renderIncidents() {
    choices('site',[['',t('All sites','전체 지점')],...[...new Set(devices.map(d=>d.site).filter(Boolean))].map(s=>[s,s])])
    choices('which',[['',t('All devices','전체 기기')],...devices.map(d=>[d.id,label(d.id)])])
    const filter = $('what').value
    const rows = devices.flatMap(d=>(d.events ?? []).map(e=>({...e,device:d.id}))).sort((a,b)=>b.at-a.at)
    visibleEvents = rows.filter(e=>(!$('which').value || e.device === $('which').value) &&
      (filter === 'all' || (filter === 'alerts' ? e.delivery !== 'off'
        : filter === 'failed' ? ['failed','unknown'].includes(e.delivery) : e.kind === filter)))
    const failed = demo ? !disk : devices.some(d=>d.storage==='error')
    const channels = [...new Set(devices.flatMap(d=>d.channels ?? []))]
    const channel = key=>({pushover:'Pushover',telegram:'Telegram',discord:'Discord',webhook:'Webhook'})[key]
    $('storage').textContent = (failed ? t('History unavailable · memory only','저장 불가 · 메모리에만 보관')
      : demo ? t('Browser history','브라우저에 저장') : devices.some(d=>d.storage==='disk') ? t('Saved on developer PC','개발자 PC에 저장') : t('Session only','세션에만 저장'))
      + ' · ' + (demo ? t('Simulated alerts','모의 알림') : channels.length ? channels.map(channel).join(' + ') : t('Alerts off','알림 꺼짐'))
    $('download').disabled = !visibleEvents.length
    const kind = e=>({
      link:t('Agent connection','에이전트 연결 장애'),worker:t('Worker outage','워커 중단'),
      idle:t('Idle agent','에이전트 대기'),held:t('Restart paused','자동 복구 보류'),
      failed:t('Recovery unconfirmed','복구 미확인'),verified:t('Automatic recovery verified','자동 복구 검증 완료'),
      quote:t('Price mismatch','금액 불일치')
    })[e.kind]
    const eventText = e=>kind(e) + (e.change==='opened' ? t(' · detected',' · 감지') :
      e.change==='cleared' ? t(' · cleared',' · 해소') : '') +
      (e.ms===null ? '' : ' · '+(e.ms/1000).toFixed(1)+t(' s','초'))
    const delivery = e=>({off:t('Log only','기록만'),preview:t('Preview','미리보기'),
      sent:t('Delivered','전송 성공'),failed:t('Failed','전송 실패'),queued:t('Queued','대기 중'),unknown:t('Unconfirmed','전송 미확인')})[e.delivery]
    const last = visibleEvents.find(e=>e.delivery !== 'off')
    $('routes').hidden = !last
    $('mobileDelivery').textContent = demo
      ? t('Mobile push preview · no notification is sent.','모바일 푸시 미리보기 · 실제 알림은 전송되지 않습니다.')
      : channels.includes('pushover') ? t('Pushover mobile alerts enabled','Pushover 모바일 알림 사용 중')
      : t('Pushover mobile alerts off','Pushover 모바일 알림 꺼짐')
    $('routeLabel').textContent = demo ? t('Pushover · Telegram · Discord preview','Pushover · Telegram · Discord 미리보기') : t('Latest delivery by channel','최근 알림의 채널별 결과')
    $('routeText').textContent = !last ? '' : demo ? formatAlert(last) :
      Object.entries(last.channels ?? {}).map(([key,value])=>channel(key)+' · '+delivery({delivery:value})).join(' / ') || delivery(last)
    $('inbox').hidden = !!visibleEvents.length && !last
    $('inbox').className = ['failed','unknown'].includes(last?.delivery) ? 'problem' : ''
    $('inbox').textContent = last
      ? [delivery(last),label(last.device),eventText(last)].join(' · ') : t('No matching events.','해당 이력이 없습니다.')
    const list = $('timeline')
    const signature = JSON.stringify([ko,visibleEvents])
    if (list.dataset.signature === signature) return
    list.dataset.signature = signature
    list.replaceChildren(...visibleEvents.map(e=>{
      const row = element('li','')
      const when = new Date(e.at)
      const time = element('time',when.toLocaleDateString(ko?'ko-KR':'en-GB')+' '+clock(e.at))
      time.dateTime = when.toISOString()
      const jump = element('button',label(e.device))
      jump.onclick = () => {
        $('site').value = $('search').value = ''
        $('filter').value = 'all'
        selected = e.device
        $('hashbox').open = false
        paint()
        $('detail').scrollIntoView({block:'center'})
      }
      row.append(time,jump,element('span',eventText(e),e.change),element('span',e.channels ? Object.entries(e.channels).map(([key,value])=>channel(key)+(value==='sent'?' ✓':' ×')).join(' · ') : delivery(e),'badge '+e.delivery))
      return row
    }))
  }
  function download(data,type,name) {
    const link = element('a','')
    link.href = URL.createObjectURL(new Blob([data],{type}))
    link.download = name
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  $('download').onclick = () => download(JSON.stringify(visibleEvents,null,2),'application/json','shares-incidents.json')
  const metrics = () => report(devices,Number($('window').value),Date.now())
  $('csv').onclick = () => download(reportCsv(metrics()),'text/csv','shares-report.csv')
  $('window').onchange = renderReport
  function renderReport() {
    const {totals,rows} = metrics()
    const seconds = ms => ms === null ? '—' : (ms/1000).toFixed(1)+t(' s','초')
    const signature = JSON.stringify([ko,rows])
    if ($('summary').dataset.signature === signature) return
    $('summary').dataset.signature = signature
    const fields = [
      [t('Worker stops','워커 중단'),totals.worker],[t('Link losses','연결 장애'),totals.link],
      [t('Worker restored','워커 정상화'),totals.restored],[t('Mean recovery','평균 복구 시간'),seconds(totals.meanMs)],
      [t('Auto-verified','자동 복구 검증'),totals.verified],[t('Alert issues','알림 실패·미확인'),totals.failedAlerts]
    ]
    $('summary').replaceChildren(...fields.map(([title,value])=>{
      const card = element('div','')
      card.append(element('span',title),element('strong',String(value)))
      return card
    }))
    const max = Math.max(1,...rows.map(r=>r.link+r.worker))
    $('breakdown').replaceChildren(...rows.map(r=>{
      const row = element('div','','barrow')
      const meter = element('meter','')
      meter.min = 0
      meter.max = max
      meter.value = r.worker+r.link
      meter.setAttribute('aria-label',label(r.device)+t(' incidents',' 장애 건수'))
      row.append(element('b',label(r.device)),meter,
        element('span',t('Worker ','워커 ')+r.worker+t(' · Link ',' · 연결 ')+r.link+t(' · Mean ',' · 평균 ')+seconds(r.meanMs)))
      return row
    }))
  }
  let generation = 0
  const failures = new Set()
  async function refresh(op, id, ticket) {
    if (op && (access.readOnly() || pending.has(id))) return
    if (op) pending.add(id)
    else if (busy && !id) return
    else busy = true
    let request
    void programs.poll()
    try {
      if (op) paint()
      if (fleet) {
        if (op) fleet.act(id,op,ticket?.id)
        ingest(fleet.read())
      } else {
        if (op) {
          const headers = { ...access.headers(),'X-Device':id }
          if (ticket) headers['X-Incident'] = ticket.id
          const reply = await fetch('/'+op,{method:'POST',headers,signal:AbortSignal.timeout(20000)})
          if (reply.status===401) { location.reload(); return }
          if (!reply.ok) throw Error()
        }
        request = ++generation
        const reply = await fetch('/fleet',{headers:access.headers(),signal:AbortSignal.timeout(4000)})
        if (reply.status===401) { location.reload(); return }
        if (!reply.ok) throw Error()
        const rows = await reply.json()
        if (request === generation) ingest(rows)
        else if (!op) return
        if (ticket) {
          const live = rows.find(d=>d.id===id)
          if (live?.active !== ticket.revision || live.digest !== ticket.digest || live.price !== '12.50') throw Error()
        }
      }
      if (ticket && (fleet || request === generation)) {
        const current = devices.find(d => d.id === id)
        if (current?.active !== ticket.revision || current.digest !== ticket.digest || current.price !== '12.50') throw Error()
        restored.set(id,ticket)
        record(id,'restored',ticket.revision)
        if (selected === id) $('filter').value = 'all'
      }
      if (op) failures.delete(id)
      error = failures.size ? 'action' : ''
      updated = Date.now()
    } catch {
      if (op) {
        failures.add(id)
        error = 'action'
        restored.delete(id)
        devices = devices.map(d=>d.id === id ? {id,state:'waiting',name:d.name,site:d.site,
          events:d.events,storage:d.storage,alerts:d.alerts,lastSeen:d.lastSeen} : d)
      } else if (request === generation || demo) {
        error = 'connection'
        updated = null
        // Console connectivity is separate from a failure at the field site.
        devices = devices.map(d=>({id:d.id,name:d.name,site:d.site,state:'waiting',
          events:d.events,storage:d.storage,alerts:d.alerts,lastSeen:d.lastSeen}))
      }
    } finally {
      if (op) pending.delete(id)
      else busy = false
      paint()
    }
  }
  $('lang').onclick = () => { ko = !ko; words(); if (!$('workspace').hidden) paint() }
  $('site').onchange = $('which').onchange = $('what').onchange = $('filter').onchange = paint
  $('search').oninput = paint
  $('refresh').onclick = () => { failures.clear(); error = ''; refresh() }
  function begin() {
    refresh()
    setInterval(() => refresh(),2000)
  }
  words()
  if (demo) begin()
}
startConsole()
