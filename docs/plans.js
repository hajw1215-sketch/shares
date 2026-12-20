// Keep edits stable across the dashboard's periodic device polls.
function sitePlans({$,t,access,fleet,refresh,label,el,status,actionName}) {
  const demo=!!fleet, box=$('planBox'), site=$('planSite'), at=$('planAt')
  const save=$('planSave'), hint=$('planHint'), feedback=$('planFeedback')
  let mode, devices=[], selection=[], working=false, reading=false, last=''
  const time=value=>new Date(value).toLocaleString()
  const request=async payload=>demo ? fleet.plan(payload) : access.api('/plans',payload)
  const failure=()=>{feedback.textContent=t('Check the site, time and live versions. Reopen to refresh.','지점, 시간, 실행 버전을 확인하고 다시 열어 주세요.')}
  function showJobs(jobs) {
    const key=JSON.stringify([t('en','ko'),jobs])
    if (last===key) return
    last=key
    $('planJobs').replaceChildren(...jobs.map(j=>{
      const row=el('article','')
      row.append(el('strong',j.site+' · '+status(j.state)),el('small',time(j.at)+' · '+j.actor))
      for (const item of j.items) {
        const result=j.results?.find(r=>r.id===item.id)
        row.append(el('div',[item.id,item.target,item.digest.slice(0,10),result && status(result.result)].filter(Boolean).join(' · ')))
      }
      if (j.state==='pending') {
        const cancel=el('button',t('Cancel schedule','예약 취소'))
        cancel.onclick=()=>submit({action:'cancel',id:j.id})
        row.append(cancel)
      }
      return row
    }))
    if (!jobs.length) $('planJobs').append(el('p',t('No scheduled updates yet.','예약한 업데이트가 없습니다.')))
  }
  async function reload() {
    if (reading || working || !box.open || mode!=='history' || !access.admin()) return
    reading=true
    try {
      const rows=await request()
      if (mode==='history' && !working && access.admin()) showJobs(rows)
    } catch { failure() } finally { reading=false }
  }
  async function submit(payload) {
    if (working || !access.admin()) return
    working=save.disabled=true
    try {
      const rows=await request(payload)
      await refresh()
      if (!access.admin() || !box.open) return
      if (payload.action==='move') open('move')
      else {open('history');showJobs(rows)}
      feedback.textContent=actionName(payload.action)+' · '+status('ok')
    } catch { failure() } finally { working=false;save.disabled=!selection.length }
  }
  function draw() {
    const move=mode==='move'
    selection=[]
    function count() {
      save.disabled=working || !selection.length
      save.textContent=(move ? t('Assign to site','지점 배정') : t('Confirm schedule','예약 확정'))+' · '+selection.length
    }
    $('planRows').replaceChildren(...devices.filter(d=>move || d.site===site.value).map(d=>{
      const row=el('label',''), check=el('input',''), info=el('span',label(d.id)+' · '+d.id)
      const eligible=d.update && ['idle','online'].includes(d.state) && (d.active!==d.update.revision || d.digest!==d.update.digest)
      check.type='checkbox'
      check.disabled=!move && !eligible
      check.checked=!move && !!eligible
      info.append(el('small',move ? d.site : !d.update ? t('Monitoring only','모니터링 전용') :
        !['idle','online'].includes(d.state) ? status('unavailable') : !eligible ? t('Already current','최신 버전') :
        (d.active || '—')+' → '+d.update.revision))
      if (!move && eligible) info.append(el('code',d.update.digest))
      row.append(check,info)
      check.onchange=()=>{
        selection=selection.filter(x=>x.id!==d.id)
        if (check.checked) selection.push(move ? {id:d.id} :
          {id:d.id,from:d.active,previous:d.digest,target:d.update.revision,digest:d.update.digest})
        count()
      }
      check.onchange()
      return row
    }))
    count()
  }
  function open(tab) {
    mode=tab
    feedback.textContent=''
    last=''
    $('planJobs').replaceChildren()
    $('planFields').hidden=tab==='history'
    $('planAssign').hidden=tab!=='move'
    $('planChoose').hidden=$('planTime').hidden=tab!=='schedule'
    for (const key of ['Schedule','Move','History']) $('plan'+key).setAttribute('aria-pressed',key.toLowerCase()===tab)
    hint.textContent=demo ? t('Simulation · keep this tab open. Reloading resets the fleet.','실습 중 · 탭을 열어 두세요. 페이지를 새로 고치면 초기화됩니다.') :
      t('Keep the center running. Changed devices are skipped. Jobs expire five minutes after the scheduled time.','중앙 서버를 켜 두세요. 변경된 기기는 건너뛰고 예약 시각 5분 후에는 만료됩니다.')
    if (!box.open) box.showModal()
    box.scrollTop=0
    if (tab==='history') return void reload()
    const sites=[...new Set(devices.map(d=>d.site))]
    site.replaceChildren(...sites.map(name=>{
      const option=el('option',name+' · '+devices.filter(d=>d.site===name).length)
      option.value=name
      return option
    }))
    $('planNames').replaceChildren(...sites.map(s=>el('option',s)))
    $('planName').value=''
    const when=new Date(Date.now()+(demo ? 20000 : 3600000))
    at.value=new Date(when.getTime()-when.getTimezoneOffset()*60000).toISOString().slice(0,19)
    draw()
  }
  site.onchange=draw
  save.onclick=()=>submit(mode==='move' ? {action:'move',site:$('planName').value.trim(),ids:selection.map(x=>x.id)}
    : {action:'schedule',site:site.value,at:new Date(at.value).getTime(),items:selection})
  $('planClose').onclick=()=>box.close()
  $('planOpen').onclick=$('planSchedule').onclick=()=>open('schedule')
  $('planMove').onclick=()=>open('move')
  $('planHistory').onclick=()=>open('history')
  return (d,rows,admin,offline)=>{
    devices=rows
    $('planOpen').disabled=offline || !rows.length
    if (!admin && box.open) box.close()
    if (admin && !offline) void reload()
    $('versions').hidden=!admin || !d?.update
    if (!admin || !d?.update) return
    const connection=d.routed ? t('Private VPN','사설 VPN') : t('LAN','내부망')
    $('routeInfo').textContent=[d.site,demo ? t('Simulated','실습') : '',connection].filter(Boolean).join(' · ')
    const entries=d.versions || []
    $('versionRows').replaceChildren(...entries.map(r=>el('li',time(r.at)+' · '+actionName(r.change)+' · '+r.revision+' / '+r.digest.slice(0,10))))
    if (!entries.length) $('versionRows').append(el('li',t('No build history available.','표시할 버전 이력이 없습니다.')))
    $('tryRestart').hidden=!demo || d.state!=='online'
    $('tryRestart').onclick=()=>{fleet.restart(d.id);void refresh()}
  }
}
