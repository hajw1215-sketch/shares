'use strict'
function dispatchPanel({$,api,t,show}){
  let current,key='',epoch=0,stopWorker,busy=false
  const note=$('dpNote')
  function reset(){
    epoch++;stopWorker?.();current=null;key='';busy=false
    show('dispatchLab',false)
  }
  function execute(row){
    return new Promise(resolve=>{
      let worker,done=false
      function finish(value){
        if(done)return
        done=true;clearTimeout(timer);worker?.terminate();stopWorker=null
        resolve(value)
      }
      stopWorker=()=>finish(null)
      const timer=setTimeout(stopWorker,65000)
      try{
        worker=new Worker('/dispatch-worker.js',{type:'module'})
        worker.onmessage=e=>finish(e.data)
        worker.onerror=()=>finish(null)
        worker.postMessage({stage:row.job.stage,artifact:row.artifact})
      }catch{finish(null)}
    })
  }
  async function send(decision,extra={}){
    const n=epoch,job=current?.job
    const args=decision==='revoke'?{decision}:{decision,id:job.id,stage:job.stage,...extra}
    try{
      const response=await api('dispatch',args)
      if(n===epoch)update(response.dispatch)
    }catch{
      if(n===epoch){
        note.textContent=t('Checking the connection…','연결과 실행 상태를 확인합니다.')
        key=''
      }
    }
  }
  for(const [button,action] of [['dpGrant','approve'],['dpStop','stop'],['dpRevoke','revoke']]){
    $(button).onclick=async()=>{
      if(busy||!current)return
      busy=true
      if(action!=='approve'){epoch++;stopWorker?.()}
      try{await send(action)}finally{busy=false}
    }
  }
  function update(row){
    if(!row||!row.job&&(!row.granted||row.deviceApproval)){if(current)reset();return}
    const {job,granted}=row
    const stage=job?.stage??'idle'
    if(job?.id===current?.job?.id&&job?.changed<current?.job?.changed)return
    const k=[job?.id,stage,granted].join('/')
    show('dpRevoke',granted&&!row.deviceApproval)
    show('dpAccess',!row.deviceApproval)
    if(k===key)return
    epoch++;stopWorker?.();current=row;key=k
    show('dispatchLab',true)
    const labels={
      waiting:t('One vehicle. Which orders pay off?','차량 한 대로 최대 순수익 찾기'),
      building:t('Compiling three source files','소스 파일 3개 컴파일 중'),
      first:t('Testing the first build','첫 빌드 테스트 중'),
      repairing:t('Failure reproduced · repairing policy','오류 재현 · 메인 PC에서 수정 중'),
      retry:t('Running the same 96 tests again','수정본으로 같은 96건 재검사 중'),
      stress:t('Checking 4,096 new schedules','새 배차표 4,096건 검증 중'),
      checking:t('Host is checking the results','메인 PC에서 결과 대조 중'),
      verified:t('Verified on both devices','실행 결과 대조 완료'),
      idle:t('Ready for project tests','배차 프로젝트 실행 대기'),
      cancelled:t('Run cancelled','이번 실행 중단'),revoked:t('Approval revoked','자동 실행 해제됨'),
      disconnected:t('Connection closed','연결 종료'),expired:t('Request expired','요청 만료')
    }
    $('dpTitle').textContent=labels[stage]||t('Run stopped · verification incomplete','실행 중단 · 검증 미완료')
    note.textContent=stage==='waiting'&&!granted?t('Allow this host to run this planner and repeat its tests in this registered browser. You can revoke access here at any time.','이 브라우저에서 메인 PC의 배차 프로젝트 빌드와 재검사를 반복 실행하도록 허용합니다. 언제든 해제할 수 있습니다.'):
      stage==='verified'?t('4,096 schedules matched exhaustive search across 16,777,216 subsets.','4,096개 배차표가 16,777,216개 후보 조합을 검사한 결과와 일치합니다.'):
      t('Maximize net revenue across overlapping deliveries, including vehicle turnaround time.','배송 시간과 차량 준비 시간이 겹치지 않도록 주문을 골라 순수익을 최대화합니다.')
    const [a,b,c]=job?.results??[]
    for(const [id,v] of [['dpFirst',a],['dpRetry',b],['dpStress',c]])$(id).textContent=v?v.passed+' / '+v.count:'—'
    const lines=[]
    if(a)lines.push('#'+a.digest.slice(0,8)+'   '+t('Net income 95 → expected 65','순수익 95 → 기대값 65'))
    if(job?.method)lines.push((job.method==='local-model'?t('Local AI','로컬 AI'):t('Rule search','규칙 탐색'))+'   '+t('Subtract cost · allow exact handoff','비용 차감 · 정시 인계 허용'))
    if(b)lines.push('#'+b.digest.slice(0,8)+'   '+t('96 original schedules passed','기존 배차표 96건 통과'))
    $('dpHistory').textContent=lines.join('\n')||t('Sandbox · No personal files, screen or terminal access','격리 실행 · 개인 파일, 화면, 터미널 접근 없음')
    $('dpAccess').textContent=granted?t('Repeat runs enabled for this project only · browser must stay open','배차 프로젝트만 자동 실행 · 브라우저가 열려 있어야 합니다'):t('No automatic execution permission','자동 실행 권한 없음')
    show('dpGrant',stage==='waiting'&&!granted)
    show('dpStop',!!job?.active)
    if(row.artifact&&granted){
      const n=epoch
      void execute(row).then(result=>{
        if(n===epoch)void send('result',{digest:row.artifact.digest,result})
      })
    }
  }
  return {update,reset}
}
