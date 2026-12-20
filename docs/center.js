'use strict'
// The confirmation dialog keeps a snapshot of the selected build. The server and
// field agent both reject a deployment if the live identity has since changed.
function centerControls({$,t,access,fleet,enabled,pending,label,refresh,select,download}) {
  let approved, feedback
  const tools = fleetOperations({$,t,access,fleet,pending,label,refresh,download})
  const demo = !!fleet
  const reg = $('registration'), approval = $('approval')
  $('cancelReg').onclick = ()=>reg.close()
  $('cancelUpdate').onclick = ()=>approval.close()
  reg.onclose = ()=>{ $('regCode').value='' }
  $('addDevice').onclick = ()=>{
    if (!enabled || !access.admin()) return
    $('regHelp').textContent = demo
      ? t('Use this sample code to add a fourth simulated kiosk. Reload to start over.','예제 코드로 네 번째 가상 기기를 등록합니다. 새로고침하면 초기화됩니다.')
      : t('Enter the 15-minute code from the server. Start the paired agent first.','페어링된 에이전트를 실행한 뒤 서버에서 발급한 15분 유효 코드를 입력하세요.')
    $('regCode').readOnly = demo
    $('regCode').value = demo ? 'DEMO-04' : ''
    $('regName').value = demo ? t('Lobby 04','로비 04') : ''
    $('regSite').value = demo ? 'West' : ''
    $('regError').textContent = ''
    tools.startScan()
    reg.showModal()
  }
  $('enroll').onsubmit = async event=>{
    event.preventDefault()
    if (!access.admin() || $('regSubmit').disabled) return
    const data = {code:$('regCode').value.trim(),name:$('regName').value.trim(),site:$('regSite').value.trim()}
    if (tools.scanId()) data.device = tools.scanId()
    $('regSubmit').disabled = true
    $('cancelReg').disabled = true
    $('regError').textContent = ''
    try {
      const {id} = demo ? fleet.enroll(data) : await access.api('/enroll',data)
      reg.close()
      select(id)
      await refresh(null,id)
      $('detail').scrollIntoView({block:'start'})
    } catch {
      $('regError').textContent = t('Check the code, unique name, site and agent connection.','코드, 중복되지 않는 기기 이름, 지점과 에이전트 연결을 확인하세요.')
    } finally { $('regSubmit').disabled = $('cancelReg').disabled = false }
  }
  reg.oncancel = e=>{ if ($('regSubmit').disabled) e.preventDefault() }
  $('applyBuild').onclick = async ()=>{
    if (!approved || !access.admin() || pending.has(approved.id)) return
    const task = approved
    approved = null
    const {id} = task
    pending.add(id)
    approval.close()
    $('reviewBuild').disabled = true
    $('buildResult').textContent = t('Checking the new build…','새 버전 확인 중…')
    try {
      if (demo) fleet.deploy(task)
      else await access.api('/deploy',task)
      feedback = null
    } catch { feedback = id }
    finally {
      pending.delete(id)
      await refresh(null,id)
    }
  }
  function render(d,devices,disconnected) {
    const manage = enabled && access.admin()
    tools.render(d,devices,manage,disconnected)
    $('centerbar').hidden = !manage
    $('rollout').hidden = !manage || !d?.update
    if (!manage) return
    const full = devices.length >= (demo ? 4 : 12)
    $('addDevice').hidden = full
    $('addDevice').disabled = disconnected
    $('centerTip').textContent = demo ? (full
      ? t('Select kiosks in Batch actions to update or roll back.','일괄 작업에서 업데이트하거나 복원할 기기를 선택하세요.')
      : t('Schedule a North update, then simulate a restart on 01.','North 지점 업데이트를 예약한 뒤 01에서 재시작을 실습하세요.'))
      : t('Registered devices','등록 기기')+' · '+devices.length+' / 12'
    if (!d?.update) return
    const {revision,digest} = d.update
    const same = d.digest===digest && d.active===revision
    const possible = d.state==='idle' || (d.state==='online' && d.digest)
    $('buildTitle').textContent = same ? t('Target module active','대상 모듈 실행 중')
      : demo ? t('Update preview','업데이트 실습') : t('Signed kiosk update','서명된 키오스크 업데이트')
    $('buildChange').textContent = (same ? '' : (d.active || '—')+' → ')+revision+' / '+digest.slice(0,8)
    $('reviewBuild').hidden = same || !possible
    $('reviewBuild').disabled = pending.has(d.id) || disconnected
    $('reviewBuild').onclick = ()=>{
      approved = {id:d.id,from:d.active,previous:d.digest,target:revision,digest}
      $('confirmTarget').textContent = label(d.id)+' · '+d.id+' / '+(d.active || '—')+' → '+revision
      $('confirmDigest').textContent = digest
      $('approvalHint').textContent = demo
        ? t('Run the sample module in this browser and check the $12.50 receipt.','이 브라우저에서 예제 모듈을 실행하고 12.50달러 영수증을 확인합니다.')
        : t('Replace the pricing module on this device. Check its identity before you continue.','이 기기의 가격 계산 모듈을 교체합니다. 대상과 버전을 확인한 뒤 진행하세요.')
      approval.showModal()
    }
    const last = d.attempt
    const status = last && ({verified:t('Verified','검증 완료'),rejected:t('Rejected','거부됨'),unconfirmed:t('Unconfirmed','미확인')})[last.result]
    $('buildResult').textContent = pending.has(d.id) ? t('Checking…','확인 중…')
      : feedback===d.id ? t('Update unconfirmed. Check the active build before retrying.','업데이트 미확인 · 재시도 전에 실행 버전을 확인하세요.')
      : last ? [status,last.revision,last.actor,new Date(last.at).toLocaleString()].join(' · ')
      : d.state==='unavailable' ? t('Restore the worker before updating.','워커를 복구한 뒤 업데이트하세요.')
      : !possible ? t('Waiting for a healthy connection.','정상 연결 대기 중') : ''
  }
  return {render}
}
