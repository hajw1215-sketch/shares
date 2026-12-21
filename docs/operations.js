'use strict'
// Invitations are decoded locally. An image can fill the code but cannot enroll a device.
function readInvite(canvas,demo) {
  const {width,height} = canvas
  const rgba = canvas.getContext('2d').getImageData(0,0,width,height).data
  const text = jsQR(rgba,width,height)?.data || ''
  if (demo && text==='shares:v1:04:DEMO-04') return {id:'04',code:'DEMO-04'}
  const match = /^shares:v1:([a-f0-9]{8}):([a-f0-9]{16})$/.exec(text)
  if (demo || !match) throw Error()
  return {id:match[1],code:match[2]}
}

function fleetOperations({$,t,access,fleet,pending,label,refresh,download}) {
  const demo = !!fleet
  let identity, scanGeneration=0
  function decode(canvas) {
    const invitation = readInvite(canvas,demo)
    identity = invitation.id
    $('regCode').value = invitation.code
    $('qrState').textContent = t('QR read · Check ID ','QR 확인 · 기기 ID ')+identity
    $('regError').textContent = ''
  }
  function startScan() {
    identity = null
    scanGeneration++
    $('sampleQR').hidden = $('loadQr').hidden = true
    $('scanQr').textContent = demo ? t('Read sample QR','예제 QR 읽기') : t('Scan QR','QR 촬영')
    $('qrState').textContent = t('Read locally on this device.','이 기기에서만 판독합니다.')
    if (!demo) { $('loadQr').hidden = false; return }
    const canvas = $('sampleQR')
    canvas.hidden = false
    const size = (demoMatrix.length+8)*6
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')
    ctx.fillStyle='white'
    ctx.fillRect(0,0,size,size)
    ctx.fillStyle='black'
    demoMatrix.forEach((line,y)=>[...line].forEach((bit,x)=>{
      if (bit==='1') ctx.fillRect((x+4)*6,(y+4)*6,6,6)
    }))
  }
  $('regCode').oninput = ()=>{ identity=null; $('qrState').textContent='' }
  $('scanQr').onclick = ()=>demo ? decode($('sampleQR')) : $('qrPhoto').click()
  $('loadQr').onclick = ()=>$('qrFile').click()
  for (const input of [$('qrPhoto'),$('qrFile')]) input.onchange = async ()=>{
    const file = input.files[0]
    input.value=''
    if (!file) return
    const generation=++scanGeneration
    $('regCode').value=''
    identity=null
    let img
    try {
      if (file.size>16*1024*1024 || !/^image\/(jpeg|png|webp|gif|heic|heif)$/i.test(file.type)) throw Error()
      img=await createImageBitmap(file)
      if (generation!==scanGeneration || !$('registration').open) return
      const canvas=document.createElement('canvas')
      const scale=Math.min(1,1400/Math.max(img.width,img.height))
      canvas.width=Math.round(img.width*scale)
      canvas.height=Math.round(img.height*scale)
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
      decode(canvas)
    } catch {
      $('qrState').textContent=t('Cannot read QR. Try a closer photo or enter the code.','QR을 읽지 못했습니다. 가까이에서 다시 찍거나 코드를 입력하세요.')
    } finally { img?.close() }
  }

  const box=$('batchBox'), kind=$('batchKind'), list=$('batchRows')
  let devices=[],chosen=[],phase='',running=false, log=[]
  const el=(tag,text)=>{
    const node=document.createElement(tag)
    node.textContent=text
    return node
  }
  const status=r=>({
    pending:t('Scheduled','예약됨'),running:t('Running','실행 중'),cancelled:t('Cancelled','취소됨'),
    expired:t('Expired','만료됨'),review:t('Needs review','확인 필요'),
    verified:t('Verified','검증 완료'),started:t('Started','시작'),denied:t('Denied','권한 거부'),
    busy:t('Busy','작업 중'),stale:t('Build changed','버전 변경'),unavailable:t('Unavailable','연결 확인 필요'),
    rejected:t('Rejected','거부됨'),unconfirmed:t('Unconfirmed','미확인'),ok:t('OK','완료')
  })[r] || r
  const actionName=key=>({
    watch:t('Add monitor','감시 추가'),unwatch:t('Remove monitor','감시 해제'),programs:t('Windows programs','Windows 프로그램'),
    schedule:t('Schedule','예약'),move:t('Site assignment','지점 배정'),cancel:t('Cancel schedule','예약 취소'),
    restart:t('Restart','재시작'),automatic:t('Automatic recovery','자동 복구'),manual:t('Manual recovery','수동 복구'),fallback:t('Fallback','이전 버전 복구'),
    deploy:t('Update','업데이트'),rollback:t('Roll back','이전 버전 복원'),resume:t('Restore worker','워커 복구'),
    login:t('Sign in','로그인'),logout:t('Sign out','로그아웃'),enroll:t('Enrollment','기기 등록'),
    role:t('Role change','권한 변경'),setup:t('Setup','관리자 등록'),create:t('Add account','계정 추가'),
    password:t('Password change','암호 변경'),remove:t('Remove account','계정 삭제'),batch:t('Batch','일괄 작업')
  })[key] || key
  const showPlans=sitePlans({$,t,access,fleet,refresh,label,el,status,actionName})
  function pick(only) {
    phase='pick'
    chosen=[]
    const undo=kind.value==='rollback'
    const entries=devices.filter(d=>!only || d.id===only)
    $('batchHint').textContent = undo
      ? t('Restore the previous verified build. Version 1.0 agents keep it across restarts.','직전 검증 버전으로 복원합니다. 1.0 에이전트는 재시작 후에도 직전 버전을 보관합니다.')
      : t('Review the selected targets before applying. Up to three devices run at once.','선택한 대상을 검토한 뒤 최대 3대씩 동시 업데이트합니다.')
    $('batchStatus').textContent=''
    $('batchAll').hidden=false
    $('batchNext').textContent=t('Review selection','선택 검토')
    kind.disabled=false
    function count() {
      $('batchNext').disabled=!chosen.length
      $('batchStatus').textContent=t('Selected · ','선택 · ')+chosen.length
    }
    list.replaceChildren(...entries.map(d=>{
      const goal=undo ? d.prior : d.update
      const reason=!d.update ? t('Monitoring only','모니터링 전용')
        : pending.has(d.id) ? status('busy')
        : !['online','idle'].includes(d.state) || (d.state==='online' && !d.digest) ? status('unavailable')
        : !goal ? t('No previous build','이전 버전 없음')
        : d.active===goal.revision && d.digest===goal.digest ? t('Already current','최신 버전') : ''
      const line=el('label',''), cb=document.createElement('input')
      cb.type='checkbox'
      cb.disabled=!!reason
      const name=el('span',label(d.id)+' · '+d.id)
      name.append(el('small',reason || (d.active || '—')+' → '+goal.revision))
      line.append(cb,name)
      cb.onchange=()=>{
        chosen=chosen.filter(item=>item.id!==d.id)
        if (cb.checked && !cb.disabled) chosen.push({id:d.id,from:d.active,previous:d.digest,target:goal.revision,digest:goal.digest})
        count()
      }
      if (only && !reason) {cb.checked=true; cb.onchange()}
      return line
    }))
    count()
  }
  function review() {
    phase='approve'
    kind.disabled=true
    $('batchAll').hidden=true
    $('batchHint').textContent=t('Each device completes independently. Successful changes stay applied if another fails.','기기별로 처리합니다. 일부가 실패해도 성공한 기기는 변경된 버전을 유지합니다.')
    list.replaceChildren(...chosen.map(item=>{
      const line=el('div',label(item.id)+' · '+item.id+' / '+(item.from || '—')+' → '+item.target)
      line.append(el('code',item.digest))
      return line
    }))
    $('batchNext').textContent=actionName(kind.value)+' · '+chosen.length
  }
  function open(only) {
    if (!access.admin() || running) return
    kind.value=only ? 'rollback':'deploy'
    pick(only)
    box.showModal()
  }
  $('batchOpen').onclick=()=>open()
  $('batchClose').onclick=()=>box.close()
  box.oncancel=event=>{ if (running) event.preventDefault() }
  kind.onchange=()=>pick()
  $('batchAll').onclick=()=>{
    for (const input of list.querySelectorAll('input:enabled')) {input.checked=true;input.onchange()}
  }
  $('batchNext').onclick=async()=>{
    if (running || !access.admin()) return
    if (phase==='done') return box.close()
    if (!chosen.length) return
    if (phase==='pick') return review()
    running=true
    const action=kind.value, items=chosen.slice()
    items.forEach(item=>pending.add(item.id))
    $('batchClose').disabled=$('batchNext').disabled=true
    $('batchStatus').textContent=t('Verifying devices…','기기별 검증 중…')
    let results
    try {
      if (demo) {
        const batch=Date.now().toString(36)
        results=items.map(item=>{
          try {fleet.deploy(item,action,batch);return {id:item.id,result:'verified'}}
          catch {return {id:item.id,result:'rejected'}}
        })
      } else results=(await access.api('/batch',{action,items})).results
    } catch {
      results=items.map(item=>({id:item.id,result:'unconfirmed'}))
    } finally {
      running=false
      items.forEach(item=>pending.delete(item.id))
      $('batchClose').disabled=$('batchNext').disabled=false
    }
    phase='done'
    list.replaceChildren(...results.map(row=>el('div',label(row.id)+' · '+status(row.result))))
    $('batchStatus').textContent=status('verified')+' · '+results.filter(r=>r.result==='verified').length+' / '+items.length
    $('batchNext').textContent=t('Done','완료')
    await refresh(null,items[0].id)
  }
  async function reloadLog() {
    if (!access.admin()) return
    $('auditSave').disabled=true
    $('auditRows').replaceChildren()
    try {
      log=demo ? fleet.audit() : await access.api('/audit')
      if (!access.admin()) return
      $('auditInfo').textContent=(demo ? t('Simulation · this tab','실습 · 현재 탭') : t('Latest 1,000 entries','최근 1,000건'))+' · '+log.length
      $('auditRows').replaceChildren(...log.map(row=>{
        const item=el('li','')
        const info=[new Date(row.at).toLocaleString(),row.actor,row.batch?.slice(0,8)].filter(Boolean).join(' · ')
        item.append(el('small',info),el('b',[actionName(row.action),row.target,row.role,row.revision,status(row.result)].filter(Boolean).join(' · ')))
        return item
      }))
      $('auditSave').disabled=!log.length
    } catch { $('auditInfo').textContent=t('Log unavailable','기록을 불러오지 못했습니다.') }
  }
  $('auditOpen').onclick=()=>{ $('auditBox').showModal(); reloadLog() }
  $('auditClose').onclick=()=>$('auditBox').close()
  $('auditReload').onclick=reloadLog
  $('auditSave').onclick=()=>{ if (access.admin()) download(JSON.stringify(log,null,2),'application/json','shares-audit.json') }
  function render(d,rows,admin,disconnected) {
    devices=rows
    showPlans(d,rows,admin,disconnected)
    for (const key of ['cpu','memory','disk']) {
      const value=d?.resources?.[key]
      const known=Number.isFinite(value)
      $(key+'Value').textContent=known ? value+'%' : '—'
      $(key+'Meter').hidden=!known
      if (known) $(key+'Meter').value=value
    }
    kind.setAttribute('aria-label',t('Batch action','일괄 작업 유형'))
    $('batchOpen').disabled=disconnected || !rows.length || running
    $('auditOpen').disabled=disconnected
    $('undoBuild').hidden=!admin || !d?.prior || !d.update
    $('undoBuild').disabled=disconnected || pending.has(d?.id)
    $('undoBuild').onclick=()=>open(d.id)
  }
  return {render,startScan,scanId:()=>identity}
}
