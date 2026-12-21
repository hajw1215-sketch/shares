// These demo readings never consult the browser host.
function programPanel({$,t,demo,center,access,label,element,clock}) {
  let expanded=''
  const example=(name,count,mib,history)=>({name,count,mib,history,checkedAt:Date.now(),window:true,
    hung:history.endsWith('h'),restart:name==='Checkout.exe'?'armed':'off',delivery:'preview',
    stats:{up:history.replace(/[^1]/g,'').length,down:history.replace(/1/g,'').length,unknown:0}})
  let local=demo ? [
    example('Checkout.exe',1,146,'111111111111001111111111111111'),
    example('PrintBridge.exe',0,0,'111111111111111111111111110000'),
    example('DisplayHost.exe',2,238,'111111111111111111111111111hhh')
  ] : []
  let editable=demo, windows=true, unavailable=false, writing=false, seq=0
  let devices=[], disconnected=false, last=Date.now()
  const canEdit=()=>editable && access.admin() && !unavailable && !disconnected
  const stamp=row=>{
    row.checkedAt=Date.now()
    const value=!row.count?'0':row.hung?'h':'1'
    row.history=(row.history+value).slice(-30)
    row.stats[value==='1'?'up':'down']++
  }
  function simulate(r,action) {
    if (!demo || !canEdit()) return
    const row=local.find(v=>v.name===r.name)
    if (!row) return
    const version=row.version=(row.version??0)+1
    row.hung=action==='freeze'
    row.count=action==='stop'?0:1
    row.mib=row.count?88:0
    if (row.restart==='held' && row.count) row.restart='armed'
    row.preview=action
    stamp(row)
    if (row.restart==='armed' && action==='stop') {
      row.restart='waiting'
      setTimeout(()=>{
        if (!local.includes(row) || row.version!==version) return
        stamp(row)
        row.restart='cooldown'
        row.cooldownUntil=Date.now()+10000
        row.count=1
        row.mib=96
        row.preview='restart'
        stamp(row)
        render(devices,disconnected)
      },2200)
    } else if (row.restart==='waiting') row.restart='armed'
    render(devices,disconnected)
  }
  const rate=stats=>stats?.up+stats?.down>0?(100*stats.up/(stats.up+stats.down)).toFixed(1)+'%':'—'
  const restartText=key=>({
    off:t('Off','꺼짐'),waiting:t('Waiting for confirmation','확인 대기'),armed:t('Allowed','허용됨'),
    cooldown:t('Cooldown','재시작 대기 시간'),mismatch:t('Path mismatch','경로 불일치'),
    held:t('Paused · check locally','보류 · 현장 확인 필요'),launched:t('Launched · verifying','실행 요청 · 확인 중')
  })[key]??'—'
  const deliveryText=key=>({
    off:t('Off','꺼짐'),ready:t('Ready','대기'),queued:t('Queued','발송 대기'),
    sent:t('Sent','전송 성공'),failed:t('Failed','실패'),preview:t('Preview','모의 알림')
  })[key]??'—'
  function details(r,key) {
    const box=element('div','','watchInfo')
    const s=r.stats
    const readout=element('div','','healthCounts')
    const field=(title,value)=>{
      const block=element('div',title)
      block.append(element('b',value))
      readout.append(block)
    }
    field(t('Healthy / checked','정상 / 판정'),s?s.up+' / '+(s.up+s.down):'—')
    field(t('Failed / unknown','장애 / 미확인'),s?s.down+' / '+s.unknown:'—')
    field(t('Automatic restart','자동 재시작'),restartText(r.restart))
    field(t('Chat alerts','메신저 알림'),r.channels?Object.entries(r.channels).map(([k,v])=>
      (k==='telegram'?'Telegram':'Discord')+' · '+deliveryText(v)).join(' / '):deliveryText(r.delivery))
    box.append(readout)
    const mode=r.count&&!r.window?t('Process only · no window check. ','창이 없어 실행 여부만 확인합니다. '):''
    box.append(element('p',mode+t('Unknown checks are excluded. Frozen windows are never force-closed.','미확인은 가동률에서 제외하며 응답 없는 창을 강제 종료하지 않습니다.')))
    if (r.storage==='memory') box.append(element('p',t('Storage unavailable · session only','저장 불가 · 현재 세션만 집계')))
    if (demo) {
      const preview=({freeze:t('Not responding','응답 없음'),stop:t('Stopped','중단'),restore:t('Recovered','정상화'),restart:t('Restart verified','재시작 확인')})[r.preview]
      box.append(element('p','Telegram · Discord  /  '+(preview??(r.hung?t('Not responding','응답 없음'):r.count?t('Ready','대기'):t('Stopped','중단')))+'  ·  '+t('Simulation only','실제 전송 없음'),'previewNote'))
      if (canEdit()) {
        const actions=element('div','','buttons')
        for (const [op,title] of [['freeze',t('Simulate freeze','응답 없음 재현')],['stop',t('Simulate exit','종료 재현')],['restore',t('Restore','정상화')]]) {
          const b=element('button',title)
          b.dataset.key=op+key
          b.onclick=()=>simulate(r,op)
          actions.append(b)
        }
        box.append(actions)
      }
    } else box.append(element('p',t('Manage permissions on this PC in the Windows launcher.','각 PC의 Windows 런처에서 재시작 권한을 관리하세요.')))
    return box
  }
  function render(items,offline) {
    devices=items
    disconnected=offline
    const rows=offline?[]:[
      ...local.map(r=>({...r,host:demo?t('Demo PC','가상 PC'):t('Management PC','관리 PC'),local:true})),
      ...items.flatMap(d=>d.state==='offline'?[]:(d.programs??[]).map(r=>({...r,host:label(d.id),device:d.id})))
    ]
    $('watchAdd').hidden=!canEdit()
    $('watchAdd').disabled=local.length>=8 || writing
    $('watchHelp').textContent=offline || unavailable ? t('Connection lost. Checks unavailable.','연결이 끊겨 상태를 확인할 수 없습니다.')
      : demo ? t('Simulation · Select Checkout.exe and simulate an exit to try automatic restart.','모의 감시 · Checkout.exe를 선택하고 종료를 재현하면 자동 재시작을 볼 수 있습니다.')
      : t('10 s checks · Select a program for details.','10초마다 확인합니다. 프로그램 이름을 눌러 상세 정보를 확인하세요.')+
        (windows?'':t(' Local checks require Windows.',' 이 PC 감시는 Windows 전용입니다.'))
    if (demo && !canEdit()) $('watchHelp').textContent=t('Simulation · Read only','모의 감시 · 읽기 전용')
    const list=$('watchRows')
    const signature=JSON.stringify([expanded,rows,canEdit(),writing,$('watchHelp').textContent])
    if (list.dataset.signature===signature) return
    list.dataset.signature=signature
    const focus=list.contains(document.activeElement)?document.activeElement.dataset.key:null
    $('watchEmpty').hidden=rows.length>0
    $('watchHeader').hidden=!rows.length
    $('watchEmpty').textContent=offline || unavailable?t('No current data','현재 데이터 없음'):canEdit()
      ? t('Add an executable name such as notepad.exe to start checking this PC.','메모장 등 감시할 실행 파일 이름을 추가하세요. 예시 notepad.exe')
      : t('No programs reported by connected PCs.','연결된 PC에서 보고한 프로그램이 없습니다.')
    list.replaceChildren(...rows.map(r=>{
      const line=element('div','','watchLine')
      const key=JSON.stringify([r.device,r.name])
      const name=element('button',r.name,'watchName')
      name.setAttribute('aria-expanded',String(expanded===key))
      name.dataset.key='detail'+key
      name.onclick=()=>{expanded=expanded===key?'':key;render(devices,disconnected)}
      name.append(element('small',r.host+' · '+clock(r.checkedAt)))
      const state=r.count===null?t('Unknown','확인 불가'):r.hung?t('Not responding','응답 없음'):r.count?t('Running','실행 중'):t('Stopped','중단')
      const badge=element(demo&&canEdit()?'button':'span',state,'badge '+(r.count===null?'waiting':r.hung?'hung':r.count?'online':'unavailable'))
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
      const instances=element('span',r.count??'—','measure')
      instances.append(element('small',t(r.count===1?' instance':' instances','개')))
      const memory=element('span',r.mib===null?'—':r.mib+' MiB','measure')
      const remove=element('span','')
      if (canEdit() && r.local) {
        const b=element('button','×','removeWatch')
        b.dataset.key='remove'+r.name
        b.setAttribute('aria-label',t('Stop monitoring ','감시 해제 ')+r.name)
        b.disabled=writing
        b.onclick=()=>{if (confirm(t('Stop monitoring '+r.name+'?',r.name+' 감시를 해제할까요?'))) void change('remove',r.name)}
        remove.append(b)
      }
      const percent=element('strong',rate(r.stats),'rate')
      percent.append(element('small',t(' · 24h',' · 24시간')))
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
    writing=true
    $('watchError').textContent=$('watchNotice').textContent=''
    try {
      if (!/^[\p{L}\p{N}_][\p{L}\p{N}_. ()+-]{0,59}\.exe$/iu.test(name) ||
          action==='add' && (local.length>=8 || local.some(r=>r.name.toLowerCase()===name.toLowerCase()))) throw Error()
      if (demo) {
        if (action==='add') local.push(example(name,1,84,'1'))
        else local=local.filter(r=>r.name!==name)
      } else await update({action,name})
      $('watchDialog').close()
    } catch {
      $(action==='add'?'watchError':'watchNotice').textContent=t('Check the .exe name, duplicates and permissions.','실행 파일 이름(.exe), 중복 여부와 권한을 확인하세요.')
    } finally { writing=false;render(devices,disconnected) }
  }
  $('watchAdd').onclick=()=>{
    $('watchName').value=$('watchError').textContent=''
    $('watchDialog').showModal()
    $('watchName').focus()
  }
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
