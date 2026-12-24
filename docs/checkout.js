'use strict'
function checkoutPanel({$,api,t,show}){
  const run=$('checkoutRun'),stop=$('checkoutStop'),note=$('checkoutNote')
  let current,epoch=0,worker,cancel,processing='',action=false
  function reset(){
    epoch++;cancel?.();processing='';action=false;current=null
    show('checkout',false)
  }
  function execute(job){
    return new Promise(resolve=>{
      let finished=false
      const end=value=>{
        if(finished)return
        finished=true
        clearTimeout(timeout);worker?.terminate();worker=cancel=null
        resolve(value)
      }
      const timeout=setTimeout(()=>end(null),8000)
      cancel=()=>end(null)
      try{
        worker=new Worker('/checkout-worker.js')
        worker.onmessage=e=>end(e.data)
        worker.onerror=()=>end(null)
        worker.postMessage({stage:job.stage,...job.artifact})
      }catch{end(null)}
    })
  }
  async function send(job,decision,extra={}){
    const n=epoch
    try{
      const result=await api('checkout',{id:job.id,stage:job.stage,decision,...extra})
      if(n===epoch&&current?.stage===job.stage)update(result.checkout)
    }catch{
      if(n===epoch&&current?.stage===job.stage){
        note.textContent=t('Receipt unavailable. Checking host…','응답을 확인할 수 없어 연결을 다시 확인합니다.')
        processing=''
      }
    }
  }
  async function click(decision){
    if(!current||action)return
    action=true
    if(decision==='stop'){epoch++;cancel?.()}
    const n=epoch
    try{await send(current,decision)}
    finally{if(n===epoch)action=false}
  }
  run.onclick=()=>click('approve')
  stop.onclick=()=>click('stop')
  function update(job){
    if(!job){if(current)reset();return}
    if(current&&current.id!==job.id)reset()
    if(job.id===current?.id&&job.stage===current.stage&&processing)return
    current=job;processing=job.stage
    const labels={
      waiting:t('Approve one checkout test','가격 계산 테스트 1회 승인'),
      first:t('Running eight orders','첫 빌드 · 주문 8건 실행 중'),
      repairing:t('The host is repairing the discount rule','메인 PC가 할인 계산 오류를 수정하고 있습니다'),
      retry:t('Checking the new build','수정 빌드 · 같은 주문 8건 재검사 중'),
      verified:t('All 8 tests passed on this device','이 기기에서 8건 모두 통과'),
      baseline:t('Checking the original working version','기준 버전 재검사 중'),
      restored:t('Repair stopped · baseline verified','수정 중단 · 기준 버전 검증 완료'),
      failed:t('Test stopped','테스트 실패'),cancelled:t('Test cancelled','테스트 취소'),
      expired:t('Request expired','요청 만료'),'no-failure':t('No failure reproduced','오류가 재현되지 않았습니다.')
    }
    show('checkout',true)
    show('checkoutRun',job.stage==='waiting')
    show('checkoutStop',['waiting','first','repairing','retry','baseline'].includes(job.stage))
    $('checkoutTitle').textContent=labels[job.stage]||t('Test ended','테스트 종료')
    const labels2={first:t('Build 1','첫 빌드'),retry:t('Build 2','수정 빌드'),baseline:t('Baseline','기준 버전')}
    const rows=job.results.map(r=>labels2[r.stage]+'  ·  '+(r.error?t('Worker unavailable','실행 불가'):
      r.passed+'/8    '+t('Order 1','주문 1')+'   '+r.values[0]+' / 1250 ¢')+'    #'+r.digest.slice(0,8))
    if(job.repair)rows.splice(1,0,(job.repair.method==='local-model'?t('Host AI','메인 PC AI'):t('Rule search','규칙 탐색'))+
      '  ·  '+t('Subtract discount, minimum 0','할인 차감 · 최솟값 0')+'    '+job.repair.checks+'/'+job.repair.checks)
    $('checkoutResults').textContent=rows.join('\n')
    show('checkoutResults',rows.length>0)
    note.textContent=job.stage==='waiting'?
      t('One test, one repair attempt, then a baseline check if needed. Only the eight sample results go back. This test runs in memory without access to your files or screen.',
        '예제 8건을 실행하고 메인 PC가 수정한 버전으로 한 번 더 검사합니다. 실패하면 기준 버전을 확인합니다. 예제 결과만 전송하며 파일이나 화면에 접근하지 않습니다.'):
      job.stage==='verified'?t('The host confirmed the same results.','메인 PC에서도 같은 결과를 확인했습니다.'):
      t('The test runs in browser memory.','브라우저 메모리에서만 실행합니다.')
    if(job.artifact){
      const n=epoch
      void execute(job).then(values=>{
        if(n===epoch&&current===job)return send(job,'result',{digest:job.artifact.digest,values})
      })
    }
  }
  return {update,reset}
}
