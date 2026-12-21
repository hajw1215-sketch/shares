// These demo readings never consult the browser host.
function programPanel({$,t,demo,center,access,label,element,clock}) {
  let expanded='',channels=['Telegram','Discord']
  let period=0, lastRows=[], choices=[], kind='apps'
  const periods=()=>[t('Day','일간'),t('Week','주간'),t('Month','월간')]
  const ranges=()=>[t('24 hours','24시간'),t('7 days','7일'),t('30 days','30일')]
  const serviceName=name=>name.startsWith('svc:')
  const title=name=>serviceName(name)?name.slice(4):name
  const historyLabel=code=>({
    cpu:t('High CPU','CPU 과다'),memory:t('High memory','메모리 과다'),both:t('High CPU and memory','CPU·메모리 과다'),
    normal:t('Resource warning cleared','자원 경고 해제'),retry:t('Unconfirmed · retry after cooldown','복구 미확인 · 대기 후 재시도'),
    running:t('Running','실행 확인'),stopped:t('Stopped','종료 감지'),hung:t('Window not responding','창 응답 없음'),
    unknown:t('Check unavailable','조회 실패'),pending:t('Changing state','상태 전환 중'),missing:t('Service not found','서비스 없음'),
    paused:t('Service paused','서비스 일시 중지'),launched:t('Restart requested','재시작 요청'),
    held:t('Restart held · review on PC','재시작 보류 · 현장 확인'),mismatch:t('Different executable path','실행 경로 불일치'),
    recovered:t('Running again','정상화 확인'),verified:t('Running after restart','재시작 후 실행 확인')
  })[code]
  function record(row,code) {
    const log=row.timeline??=[]
    if (log[0]?.[1]!==code) log.unshift([Date.now(),code])
    row.timeline=log.slice(0,12)
  }
  function example(name,count,mib,history) {
    const service=serviceName(name)
    const stats={up:history.replace(/[^1]/g,'').length,down:history.replace(/1/g,'').length,unknown:0}
    const row={name,count,mib,history,checkedAt:Date.now(),window:!service,service:service?'running':undefined,
      hung:history.endsWith('h'),restart:name==='Checkout.exe'?'armed':'off',delivery:'preview',stats,
      vitals:service?undefined:{cpu:count?8:null,cpuLimit:85,memoryLimit:1024,pressure:null},
      policy:name==='Checkout.exe'?{misses:2,cooldown:3,attempts:2}:undefined,
      periods:[stats,{up:stats.up+570,down:stats.down+10,unknown:3},{up:stats.up+2180,down:stats.down+27,unknown:8}]}
    if (history.length===1) row.periods=[stats,{...stats},{...stats}]
    record(row,row.hung?'hung':!count?'stopped':'running')
    return row
  }
  function selectedStats(row) {
    return row.periods?.[period]??(period===0?row.stats:undefined)
  }
  function reportControls(rows) {
    lastRows=rows
    const labels=periods()
    for (const [i,b] of [...$('watchPeriod').children].entries()) {
      b.textContent=labels[i]
      b.setAttribute('aria-pressed',String(i===period))
      b.onclick=()=>{period=i;render(devices,disconnected)}
    }
    $('watchRate').textContent=t('Uptime','가동률')
    $('watchExport').disabled=!rows.some(r=>selectedStats(r))
    const totals=rows.reduce((a,row)=>{
      const s=selectedStats(row)
      if (s) {a.up+=s.up;a.down+=s.down;a.unknown+=s.unknown}
      return a
    },{up:0,down:0,unknown:0})
    $('watchTotals').textContent=[t('Last ','최근 ')+ranges()[period],rate(totals)+' '+t('healthy','정상'),
      totals.down+t(' failed','회 장애'),totals.unknown+t(' unknown','회 미확인')].join('  ·  ')
  }
  $('watchExport').onclick=()=>{
    const csv=[['Device','Type','Monitor','Hours','Healthy','Failed','Unknown','Availability']]
    for (const row of lastRows) {
      const s=selectedStats(row)
      csv.push([row.host,serviceName(row.name)?'service':'process',title(row.name),[24,168,720][period],
        s?.up??'',s?.down??'',s?.unknown??'',rate(s)])
    }
    const escape=v=>'"'+String(v).replace(/^([\s=+@-])/,"'$1").replaceAll('"','""')+'"'
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob(['\uFEFF'+csv.map(r=>r.map(escape).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
    link.download='ShareS-'+(demo?'demo-':'')+'uptime-'+[1,7,30][period]+'d.csv'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),3000)
  }
  function drawPicker() {
    const q=$('watchSearch').value.trim().toLowerCase()
    const entries=choices.filter(n=>serviceName(n)===(kind==='services') && n.toLowerCase().includes(q))
    $('pickApps').setAttribute('aria-pressed',String(kind==='apps'))
    $('pickServices').setAttribute('aria-pressed',String(kind==='services'))
    $('watchChoices').replaceChildren(...entries.map(n=>{
      const added=local.some(row=>row.name.toLowerCase()===n.toLowerCase())
      const b=element('button',title(n))
      b.type='button'
      b.append(element('span',added?'✓':'＋'))
      b.disabled=added||writing
      b.onclick=()=>change('add',n)
      return b
    }))
    if (!entries.length) $('watchChoices').textContent=t('No matches.','일치하는 항목이 없습니다.')
  }
  $('watchSearch').oninput=drawPicker
  $('watchSearch').onkeydown=e=>{if(e.key==='Enter') e.preventDefault()}
  $('pickApps').onclick=()=>{kind='apps';$('watchSearch').value='';drawPicker()}
  $('pickServices').onclick=()=>{kind='services';$('watchSearch').value='';drawPicker()}
  async function picker() {
    $('watchName').value=$('watchSearch').value=$('watchError').textContent=''
    $('watchSearch').placeholder=t('Search by name','이름으로 검색')
    $('watchDialog').showModal()
    $('watchSearch').focus()
    kind='apps'
    choices=[]
    drawPicker()
    $('watchChoices').textContent=t('Loading this PC…','이 PC 조회 중…')
    try {
      const result=demo?['Checkout.exe','DisplayHost.exe','Inventory.exe','Notepad.exe','ReceiptPrinter.exe','svc:EventLog','svc:Spooler','svc:W32Time']:await access.api('/catalog')
      if (!$('watchDialog').open) return
      choices=result
      drawPicker()
    } catch { $('watchChoices').textContent=t('List unavailable. Add by name below.','목록을 불러올 수 없습니다. 아래에 이름을 입력하세요.') }
  }
  function timeline(r,box) {
    if (!r.timeline?.length) return
    const area=element('div','','watchLog')
    area.append(element('b',t('Incident & recovery timeline','장애·복구 타임라인')))
    const evidence={
      stopped:r.service?t('Windows reported the service stopped.','Windows가 서비스 중지를 보고했습니다.'):t('No matching process was found.','이름이 일치하는 실행 프로세스가 없습니다.'),
      hung:t('A main window failed the response check.','메인 창이 Windows 응답 검사에 실패했습니다.'),
      paused:t('Windows reported the service paused.','Windows가 서비스 일시 중지를 보고했습니다.'),
      missing:t('Windows could not find the configured service.','Windows에서 해당 서비스 이름을 찾지 못했습니다.'),
      mismatch:t('The process path did not match the approval.','실행 경로가 승인 경로와 일치하지 않습니다.'),
      held:t('Restart withheld or not confirmed. Check the approval and cooldown locally.','재시작 보류 또는 확인 실패. 해당 PC의 권한과 대기 시간을 확인하세요.')
    }
    const fault=r.timeline.find(([,kind])=>Object.hasOwn(evidence,kind))
    if (fault) area.append(element('p',t('Last fault · ','최근 장애 단서 · ')+evidence[fault[1]]))
    const list=element('ol','')
    for (const [at,code] of r.timeline) {
      const time=new Date(at)
      const item=element('li','','stage-'+code)
      item.append(element('time',time.toLocaleDateString(undefined,{month:'short',day:'numeric'})+'  '+clock(at)),element('span',historyLabel(code)))
      list.append(item)
    }
    area.append(list)
    box.append(area)
  }
  let local=demo ? [
    example('Checkout.exe',1,146,'111111111111001111111111111111'),
    example('PrintBridge.exe',0,0,'111111111111111111111111110000'),
    example('DisplayHost.exe',2,238,'111111111111111111111111111hhh'),
    example('svc:Spooler',1,0,'111111111111111111111111111111')
  ] : []
  let editable=demo, windows=true, unavailable=false, writing=false, seq=0
  let devices=[], disconnected=false, last=Date.now()
  const canEdit=()=>editable && access.admin() && !unavailable && !disconnected
  const stamp=row=>{
    row.checkedAt=Date.now()
    const value=!row.count?'0':row.hung?'h':'1'
    row.history=(row.history+value).slice(-30)
    for (const bucket of row.periods) bucket[value==='1'?'up':'down']++
  }
  function simulate(r,action) {
    if (!demo || !canEdit()) return
    const row=local.find(v=>v.name===r.name)
    if (!row) return
    const version=row.version=(row.version??0)+1
    const down=['stop','fail'].includes(action)
    row.hung=action==='freeze'
    row.count=down?0:1
    row.mib=action==='pressure'?1840:row.count?88:0
    if (row.vitals) {
      const v=row.vitals
      v.pressure=action==='pressure'?'both':null
      v.cpu=down?null:v.pressure?96:7
      if (action!=='restore') {
        v.clue=v.pressure?'oom':action==='fail'?'denied':row.hung?'timeout':'crash'
        v.frame=down?'unavailable':'saved'
        row.samples=[{at:Date.now(),code:v.pressure??(down?'stopped':'hung'),frame:!down},...(row.samples??[])].slice(0,20)
      }
    }
    if (!down && row.policy) row.restart='armed'
    if (row.service) row.service=row.count?'running':'stopped'
    record(row,row.vitals?.pressure??(row.hung?'hung':row.count?'recovered':'stopped'))
    row.preview=action
    stamp(row)
    if (row.restart==='armed' && down) {
      row.restart='waiting'
      const attempt=n=>{
        if (!local.includes(row) || row.version!==version) return
        for (let j=1;j<row.policy.misses;j++) stamp(row)
        record(row,'launched')
        if (action==='fail') {
          row.restart=n<row.policy.attempts?'retry':'held'
          row.preview=row.restart
          record(row,row.restart)
          if (row.restart==='retry') setTimeout(()=>attempt(n+1),row.policy.cooldown*1000)
        } else {
          row.restart='cooldown'
          row.cooldownUntil=Date.now()+row.policy.cooldown*1000
          row.count=1
          row.mib=96
          row.vitals.cpu=6
          record(row,'verified')
          row.preview='restart'
        }
        stamp(row)
        render(devices,disconnected)
      }
      setTimeout(()=>attempt(1),row.policy.misses*1100)
    } else if (down && row.policy && row.restart!=='held') {
      row.restart='held'
      record(row,'held')
    }
    render(devices,disconnected)
  }
  const rate=stats=>stats?.up+stats?.down>0?(100*stats.up/(stats.up+stats.down)).toFixed(1)+'%':'—'
  const restartText=key=>({
    retry:historyLabel('retry'),off:t('Off','꺼짐'),waiting:t('Waiting for confirmation','확인 대기'),armed:t('Allowed','허용됨'),
    cooldown:t('Cooldown','재시작 대기 시간'),mismatch:t('Path mismatch','경로 불일치'),
    held:t('Paused · check locally','보류 · 현장 확인 필요'),launched:t('Launched · verifying','실행 요청 · 확인 중')
  })[key]??'—'
  const deliveryText=key=>({
    off:t('Off','꺼짐'),ready:t('Ready','대기'),queued:t('Queued','발송 대기'),
    sent:t('Sent','전송 성공'),failed:t('Failed','실패'),preview:t('Preview','모의 알림')
  })[key]??'—'
  function diagnosis(r,box,key) {
    const v=r.vitals
    if (!v || r.service) return
    const grid=element('div','','diagGrid')
    function meter(label,n,limit,unit,alarm) {
      const cell=element('div','','vital'+(alarm?' high':''))
      cell.append(element('span',label),element('b',n==null?'—':n+unit))
      const bar=element('div','','vitalBar')
      const fill=element('i','')
      fill.style.width=Math.min(100,(n??0)*100/limit)+'%'
      bar.append(fill)
      cell.append(bar,element('small',t('Limit ','기준 ')+limit+unit+t(' · 3 checks',' · 3회 연속')))
      grid.append(cell)
    }
    meter('CPU',v.cpu,v.cpuLimit,'%',v.pressure && v.pressure!=='memory')
    meter(t('Memory','메모리'),r.mib,v.memoryLimit,' MiB',v.pressure && v.pressure!=='cpu')
    box.append(grid)
    const clues={
      oom:t('Allocation failed. Check working set growth and available RAM.','메모리 할당 실패 단서가 있습니다. 사용량 추이와 여유 메모리를 확인하세요.'),
      denied:t('Access denied. Check the app account and file permissions.','접근 거부가 기록됐습니다. 앱 계정과 파일 권한을 확인하세요.'),
      disk:t('Write failure. Check free space on the data volume.','저장 공간 부족 단서가 있습니다. 데이터 드라이브 여유 공간을 확인하세요.'),
      network:t('Connection failed. Check the upstream service and DNS.','연결 실패 단서가 있습니다. 연동 서버와 DNS를 확인하세요.'),
      timeout:t('Request timed out. Check service latency.','요청 시간 초과가 기록됐습니다. 연동 서비스 지연을 확인하세요.'),
      crash:t('Unhandled error. Check the application event log.','처리되지 않은 오류 단서가 있습니다. 응용 프로그램 이벤트 로그를 확인하세요.'),
      unreadable:t('Log unavailable. Check the local file and access.','로그를 열 수 없습니다. 파일과 권한을 확인하세요.'),
      stale:t('No log update within five minutes.','최근 5분간 로그 갱신이 없습니다.'),
      unclassified:t('No recognized failure in the recent log.','최근 로그에 알려진 오류 유형이 없습니다.')
    }
    const frame={saved:t('Saved on device','해당 PC에 저장됨'),pending:t('Capturing…','저장 중…'),unavailable:t('Window unavailable','창 캡처 불가')}
    if (v.pressure) box.append(element('p',historyLabel(v.pressure)+' · '+t('Review usage before restarting.','재시작 전에 사용량을 확인하세요.'),'pressure'))
    if (v.clue) box.append(element('p',t('Last log signal · ','최근 로그 단서 · ')+clues[v.clue]))
    if (v.frame) box.append(element('p',t('Incident image · ','장애 화면 · ')+(demo?t('Simulation','모의 기록'):frame[v.frame])))
    if (demo && r.samples?.length) {
      const b=element('button',t('Incident history','장애 이력')+' ('+r.samples.length+')')
      b.dataset.key='history'+key
      b.onclick=()=>{
        const data=local.find(x=>x.name===r.name)
        const entries=$('sampleList')
        const refresh=()=>{
          entries.replaceChildren(...data.samples.map(item=>{
            const card=element('article','','sampleIncident')
            card.append(element('b',clock(item.at)+'   ·   '+historyLabel(item.code)))
            if (item.frame) {
              const app=element('div',title(r.name)+'   /   '+t('Sample window','예시 화면'),'sampleWindow')
              app.append(element('strong',item.code==='both'?'Memory allocation failed':'Waiting for a response…'))
              card.append(app)
            }
            const del=element('button',t('Delete sample','예시 삭제'))
            del.type='button'
            del.onclick=()=>{
              data.samples=data.samples.filter(x=>x!==item)
              if (!data.samples.length) $('sampleDialog').close()
              refresh()
              render(devices,disconnected)
            }
            card.append(del)
            return card
          }))
        }
        refresh()
        $('sampleDialog').showModal()
      }
      box.append(b)
    }
  }
  function details(r,key) {
    const box=element('div','','watchInfo')
    const s=selectedStats(r)
    const readout=element('div','','healthCounts')
    const field=(title,value)=>{
      const block=element('div',title)
      block.append(element('b',value))
      readout.append(block)
    }
    field(t('Healthy / checked','정상 / 판정'),s?s.up+' / '+(s.up+s.down):'—')
    field(t('Failed / unknown','장애 / 미확인'),s?s.down+' / '+s.unknown:'—')
    field(t('Automatic restart','자동 재시작'),r.service?t('Read only','읽기 전용'):restartText(r.restart))
    field(t('Chat alerts','메신저 알림'),demo&&!channels.length?deliveryText('off'):r.channels?Object.entries(r.channels).map(([k,v])=>
      (k==='telegram'?'Telegram':'Discord')+' · '+deliveryText(v)).join(' / '):deliveryText(r.delivery))
    box.append(readout)
    if (r.policy) box.append(element('p',t('Restart policy · ','재시작 정책 · ')+r.policy.misses+t(' missed checks · ','회 연속 종료 · ')+r.policy.cooldown+t(' min cooldown','분 대기')+' · '+(r.policy.attempts??1)+t(' attempt(s) max','회 한도')))
    diagnosis(r,box,key)
    timeline(r,box)
    const mode=r.service?t('Windows service · read only. ','Windows 서비스 · 조회 전용. '):r.count&&!r.window?t('Process only · no window check. ','창이 없어 실행 여부만 확인합니다. '):''
    box.append(element('p',mode+t('Unknown checks are excluded. Frozen windows are never force-closed.','미확인은 가동률에서 제외하며 응답 없는 창을 강제 종료하지 않습니다.')))
    if (!s) box.append(element('p',t('No counters for this period. Check the agent version.','이 기간의 집계가 없습니다. 에이전트 버전을 확인하세요.')))
    if (r.storage==='memory') box.append(element('p',t('Storage unavailable · session only','저장 불가 · 현재 세션만 집계')))
    if (demo) {
      const preview=({pressure:historyLabel('both'),retry:historyLabel('retry'),held:historyLabel('held'),fail:t('Stopped','중단'),freeze:t('Not responding','응답 없음'),stop:t('Stopped','중단'),restore:t('Recovered','정상화'),restart:t('Restart verified','재시작 확인')})[r.preview]
      box.append(element('p',(channels.join(' · ')||t('Alerts off','알림 꺼짐'))+'  /  '+(preview??(r.hung?t('Not responding','응답 없음'):r.count?t('Ready','대기'):t('Stopped','중단')))+'  ·  '+t('Simulation only','실제 전송 없음'),'previewNote'))
      if (canEdit()) {
        const actions=element('div','','buttons')
        for (const [op,title] of [['pressure',t('Simulate load','부하 재현')],['fail',t('Simulate failed restart','복구 실패 재현')],['freeze',t('Simulate freeze','응답 없음 재현')],['stop',t('Simulate exit','종료 재현')],['restore',t('Restore','정상화')]]) {
          if (r.service && ['pressure','freeze'].includes(op) || op==='fail' && !r.policy) continue
          const b=element('button',title)
          if (op==='fail') b.disabled=r.restart!=='armed'
          b.dataset.key=op+key
          b.onclick=()=>simulate(r,op)
          actions.append(b)
        }
        const configure=element('button',t('Settings preview','설정 미리보기'))
        configure.dataset.key='config'+key
        configure.onclick=()=>{
          const row=local.find(v=>v.name===r.name)
          $('policyOptions').hidden=!!row.service
          $('mockTarget').textContent=title(row.name)
          $('mockEnable').checked=!!row.policy
          $('mockMisses').value=row.policy?.misses??2
          $('mockDelay').value=row.policy?.cooldown??10
          $('mockAttempts').value=row.policy?.attempts??1
          $('mockTG').checked=channels.includes('Telegram')
          $('mockDC').checked=channels.includes('Discord')
          $('mockSettings').onsubmit=e=>{
            e.preventDefault()
            if (!canEdit()) return
            channels=[$('mockTG').checked?'Telegram':'',$('mockDC').checked?'Discord':''].filter(Boolean)
            if (!row.service) {
              row.version=(row.version??0)+1
              row.policy=$('mockEnable').checked?{misses:+$('mockMisses').value,cooldown:+$('mockDelay').value,attempts:+$('mockAttempts').value}:undefined
              row.restart=row.policy?row.count?'armed':'waiting':'off'
            }
            $('mockDialog').close()
            render(devices,disconnected)
          }
          $('mockDialog').showModal()
        }
        actions.append(configure)
        box.append(actions)
      }
    } else if (!r.service) box.append(element('p',t('Open Diagnostics or Incident history in the Windows launcher on the monitored PC.','해당 PC의 Windows 런처에서 Diagnostics 또는 Incident history를 열어 보세요.')))
    return box
  }
  function render(items,offline) {
    devices=items
    disconnected=offline
    const rows=offline?[]:[
      ...local.map(r=>({...r,host:demo?t('Demo PC','가상 PC'):t('Management PC','관리 PC'),local:true})),
      ...items.flatMap(d=>d.state==='offline'?[]:(d.programs??[]).map(r=>({...r,host:label(d.id),device:d.id})))
    ]
    reportControls(rows)
    $('watchAdd').hidden=!canEdit()
    $('watchAdd').disabled=local.length>=8 || writing
    $('watchHelp').textContent=offline || unavailable ? t('Connection lost. Checks unavailable.','연결이 끊겨 상태를 확인할 수 없습니다.')
      : demo ? t('Simulation · Select Checkout.exe to simulate load or a failed restart.','모의 감시 · Checkout.exe를 눌러 부하 또는 복구 실패를 재현해 보세요.')
      : t('10 s checks · Select a program for details.','10초마다 확인합니다. 프로그램 이름을 눌러 상세 정보를 확인하세요.')+
        (windows?'':t(' Local checks require Windows.',' 이 PC 감시는 Windows 전용입니다.'))
    if (demo && !canEdit()) $('watchHelp').textContent=t('Simulation · Read only','모의 감시 · 읽기 전용')
    const list=$('watchRows')
    const signature=JSON.stringify([channels,period,expanded,rows,canEdit(),writing,$('watchHelp').textContent])
    if (list.dataset.signature===signature) return
    list.dataset.signature=signature
    const focus=list.contains(document.activeElement)?document.activeElement.dataset.key:null
    $('watchEmpty').hidden=rows.length>0
    $('watchHeader').hidden=!rows.length
    $('watchEmpty').textContent=offline || unavailable?t('No current data','현재 데이터 없음'):canEdit()
      ? t('Add an executable name such as notepad.exe to start checking this PC.','메모장 등 감시할 실행 파일 이름을 추가하세요. 예시 notepad.exe')
      : t('No monitors reported by connected PCs.','연결된 PC에서 보고한 감시 대상이 없습니다.')
    list.replaceChildren(...rows.map(r=>{
      const line=element('div','','watchLine')
      const key=JSON.stringify([r.device,r.name])
      const name=element('button',title(r.name),'watchName')
      name.setAttribute('aria-expanded',String(expanded===key))
      name.dataset.key='detail'+key
      name.onclick=()=>{expanded=expanded===key?'':key;render(devices,disconnected)}
      name.append(element('small',r.host+(serviceName(r.name)?t(' · Service',' · 서비스'):'')+' · '+clock(r.checkedAt)))
      const state=['missing','paused','pending'].includes(r.service)?historyLabel(r.service):r.count===null?t('Unknown','확인 불가'):r.hung?t('Not responding','응답 없음'):r.vitals?.pressure?historyLabel(r.vitals.pressure):r.count?t('Running','실행 중'):t('Stopped','중단')
      const badge=element(demo&&canEdit()?'button':'span',state,'badge '+(r.count===null?'waiting':r.hung||r.vitals?.pressure?'hung':r.count?'online':'unavailable'))
      if (demo && canEdit()) {
        badge.dataset.key='state'+r.name
        badge.setAttribute('aria-label',r.name+' · '+state+' · '+t('Simulate change','상태 전환'))
        badge.onclick=()=>simulate(r,r.count&&!r.hung?'stop':'restore')
      }
      const strip=element('div','','checks')
      strip.setAttribute('role','img')
      const total=r.history.replace(/\?/g,'').length
      const summary=r.history.replace(/[^1]/g,'').length+'/'+total+t(' healthy · excluding unknown','회 정상 · 미확인 제외')
      strip.setAttribute('aria-label',summary)
      strip.title=summary
      for (const v of r.history.padStart(30)) strip.append(element('i','',v==='1'?'hit':v==='0'?'miss':v==='h'?'frozen':v==='?'?'unknown':''))
      const instances=element('span',serviceName(r.name)?'—':r.count??'—','measure')
      if (!serviceName(r.name)) instances.append(element('small',t(r.count===1?' instance':' instances','개')))
      const memory=element('span',serviceName(r.name)||r.mib===null?'—':r.mib+' MiB','measure')
      const remove=element('span','')
      if (canEdit() && r.local) {
        const b=element('button','×','removeWatch')
        b.dataset.key='remove'+r.name
        b.setAttribute('aria-label',t('Stop monitoring ','감시 해제 ')+r.name)
        b.disabled=writing
        b.onclick=()=>{if (confirm(t('Stop monitoring '+r.name+'?',r.name+' 감시를 해제할까요?'))) void change('remove',r.name)}
        remove.append(b)
      }
      const percent=element('strong',rate(selectedStats(r)),'rate')
      percent.append(element('small',' · '+ranges()[period]))
      line.append(name,badge,strip,percent,instances,memory,remove)
      if (expanded===key) line.append(details(r,key))
      return line
    }))
    if (focus) Array.from(list.querySelectorAll('button')).find(b=>b.dataset.key===focus)?.focus({preventScroll:true})
  }
  async function update(data) {
    const version=++seq
    const result=await access.api('/programs',data)
    if (version!==seq) return
    local=result.rows
    editable=result.editable
    windows=result.windows
    unavailable=false
  }
  let checking=false
  async function poll() {
    if (demo && Date.now()-last>=10000) {
      for (const row of local) {
        if (row.restart==='cooldown' && Date.now()>=row.cooldownUntil) row.restart=row.count?'armed':'held'
        stamp(row)
      }
      last=Date.now()
    }
    if (!center || writing || checking) return
    checking=true
    const version=seq+1
    try { await update() }
    catch { if (version===seq) {unavailable=true;local=[]} }
    finally {checking=false}
    render(devices,disconnected)
  }
  async function change(action,name) {
    if (!canEdit() || writing) return
    if (serviceName(name) && !/^svc:[\p{L}\p{N}_][\p{L}\p{N}_. ()+$-]{0,79}$/u.test(name)) { $('watchError').textContent=t('Invalid service name','서비스 이름을 확인하세요.');return }
    writing=true
    $('watchError').textContent=$('watchNotice').textContent=''
    try {
      if (!serviceName(name) && !/^[\p{L}\p{N}_][\p{L}\p{N}_. ()+-]{0,59}\.exe$/iu.test(name) ||
          action==='add' && (local.length>=8 || local.some(r=>r.name.toLowerCase()===name.toLowerCase()))) throw Error()
      if (demo) {
        if (action==='add') local.push(example(name,1,84,'1'))
        else local=local.filter(r=>r.name!==name)
      } else await update({action,name})
      $('watchDialog').close()
    } catch {
      $(action==='add'?'watchError':'watchNotice').textContent=t('Check the name, duplicates and permissions.','이름, 중복 여부와 권한을 확인하세요.')
    } finally { writing=false;render(devices,disconnected) }
  }
  $('mockClose').onclick=()=>$('mockDialog').close()
  $('watchAdd').onclick=picker
  $('watchDialog').onclose=()=>{choices=[];$('watchChoices').replaceChildren()}
  $('watchCancel').onclick=()=>$('watchDialog').close()
  $('watchForm').onsubmit=e=>{ e.preventDefault();void change('add',$('watchName').value.trim()) }
  return {render,poll}
}

function drawTrend(svg,reads,key) {
  const path=svg.querySelector('path')
  let line='',next='M'
  reads.forEach(({resources},i)=>{
    const value=resources?.[key]
    if (!Number.isFinite(value)) { next='M';return }
    const x=(30-reads.length+i)*5
    line+=next+x+' '+(40-value*.38).toFixed(1)+'l.3 0'
    next='L'
  })
  path.setAttribute('d',line)
}
