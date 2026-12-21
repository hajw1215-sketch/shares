// These demo readings never consult the browser host.
function programPanel({$,t,demo,center,access,label,element,clock}) {
  const example=(name,count,mib,history)=>({name,count,mib,history,checkedAt:Date.now()})
  let local=demo ? [
    example('Checkout.exe',1,146,'111111111111001111111111111111'),
    example('PrintBridge.exe',0,0,'111111111111111111111111110000'),
    example('DisplayHost.exe',2,238,'111111111111111111111111111111')
  ] : []
  let editable=demo, windows=true, unavailable=false, writing=false, seq=0
  let devices=[], disconnected=false, last=Date.now()
  const canEdit=()=>editable && access.admin() && !unavailable && !disconnected
  const stamp=row=>{
    row.checkedAt=Date.now()
    row.history=(row.history+(row.count?'1':'0')).slice(-30)
  }
  function render(items,offline) {
    devices=items
    disconnected=offline
    const rows=offline?[]:[
      ...local.map(r=>({...r,host:demo?t('Demo PC','가상 PC'):t('Management PC','관리 PC'),local:true})),
      ...items.flatMap(d=>d.state==='offline'?[]:(d.programs??[]).map(r=>({...r,host:label(d.id)})))
    ]
    $('watchAdd').hidden=!canEdit()
    $('watchAdd').disabled=local.length>=8 || writing
    $('watchHelp').textContent=offline || unavailable ? t('Connection lost. Checks unavailable.','연결이 끊겨 상태를 확인할 수 없습니다.')
      : demo ? t('Simulation · Click a status to simulate a change.','모의 감시 · 상태를 눌러 실행과 중단을 전환하세요.')
      : t('10 s checks · Process presence only.','10초마다 실행 여부만 확인합니다.')+
        (windows?'':t(' Local checks require Windows.',' 이 PC 감시는 Windows 전용입니다.'))
    if (demo && !canEdit()) $('watchHelp').textContent=t('Simulation · Read only','모의 감시 · 읽기 전용')
    const list=$('watchRows')
    const signature=JSON.stringify([rows,canEdit(),writing,$('watchHelp').textContent])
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
      const name=element('div',r.name,'watchName')
      name.append(element('small',r.host+' · '+clock(r.checkedAt)))
      const state=r.count===null?t('Unknown','확인 불가'):r.count?t('Running','실행 중'):t('Stopped','중단')
      const badge=element(demo&&canEdit()?'button':'span',state,'badge '+(r.count===null?'waiting':r.count?'online':'unavailable'))
      if (demo && canEdit()) {
        badge.dataset.key='state'+r.name
        badge.setAttribute('aria-label',r.name+' · '+state+' · '+t('Simulate change','상태 전환'))
        badge.onclick=()=>{
          const original=local.find(v=>v.name===r.name)
          original.count=original.count?0:1
          original.mib=original.count?88:0
          stamp(original)
          render(devices,disconnected)
        }
      }
      const strip=element('div','','checks')
      strip.setAttribute('role','img')
      const total=r.history.replace(/\?/g,'').length
      const summary=r.history.replace(/[^1]/g,'').length+'/'+total+t(' running · excluding unknown','회 실행 · 미확인 제외')
      strip.setAttribute('aria-label',summary)
      strip.title=summary
      for (const v of r.history.padStart(30)) strip.append(element('i','',v==='1'?'hit':v==='0'?'miss':v==='?'?'unknown':''))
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
      line.append(name,badge,strip,instances,memory,remove)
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
    if (demo && Date.now()-last>=10000) { local.forEach(stamp); last=Date.now() }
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
