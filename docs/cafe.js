'use strict'
function cafePanel({$,api,t,show}){
  const template=$('cafeFrame'),stageBox=$('cafeCanvas')
  let framed=null,ordering=false
  const widths=[360,768,1080],out=['wrP8hWEeq9KGTK335ZUzqosnHfHnCahpavsdvA12Hjg=','JAVd0f3qBvCLQFB9kvrP1XTh2mKS16dS8H8dZgeUnTc=']
  let current,phase='',epoch=0,kill,port,worker,artifact,wide=0,busy=false
  function scale(){
    if(!wide||!framed)return
    const ratio=Math.min(1,stageBox.clientWidth/wide)
    framed.style.transform='scale('+ratio+')'
    stageBox.style.height=Math.ceil((wide<670?985:760)*ratio)+'px'
  }
  addEventListener('resize',scale)
  function clear(){
    epoch++;kill?.();kill=null;worker?.terminate();port?.close()
    worker=port=null;ordering=false
    if(framed){
      framed.onload=null
      framed.remove()
      framed=null
    }
    show('cafeCanvas',false);wide=0
  }
  function reset(){
    clear();current=artifact=null;phase='';busy=false;show('cafeLab',false)
  }
  function request(job,decision,extra={}){
    return api('cafe',{decision,id:job.id,stage:job.stage,...extra})
  }
  function compile(files){
    return new Promise((resolve,reject)=>{
      const done=value=>{
        clearTimeout(timer);worker?.terminate();worker=kill=null
        if(value)resolve(value)
        else reject(Error('compiler'))
      }
      const timer=setTimeout(()=>done(null),45000)
      kill=()=>done(null)
      worker=new Worker('/cafe-worker.js')
      worker.onerror=()=>done(null)
      worker.onmessage=e=>done(e.data)
      worker.postMessage(files)
    })
  }
  function screen(job,width,manual,n){
    return new Promise((resolve,reject)=>{
      let timer
      const fail=reason=>{clearTimeout(timer);reject(Error(reason))}
      kill=()=>fail('frame')
      timer=setTimeout(()=>fail('timeout'),35000)
      const [markup,css,js]=artifact.bundle
      const {style,script}=artifact.hashes
      // A prior srcdoc navigation can queue an about:blank load. Mount a
      // fresh sandbox with srcdoc already set before transferring the port.
      const frame=template.cloneNode(false)
      framed=frame
      wide=width
      framed.width=String(width);framed.height=String(width<670?985:760)
      show('cafeCanvas',true);scale()
      const pair=new MessageChannel()
      port=pair.port1
      const own=port
      port.onmessage=async({data})=>{
        if(epoch!==n||own!==port)return
        if(manual&&typeof data.ordering==='boolean'){ordering=data.ordering;return}
        if(data.error){fail('frame');return}
        if(data.result&&!manual){
          clearTimeout(timer);kill=null;own.close();resolve(data.result);return
        }
        if(!Number.isInteger(data.call)||!data.payload)return
        try{
          const {reply}=await request(job,'api',{request:data.payload})
          if(n===epoch)own.postMessage({call:data.call,reply})
          if(manual&&data.payload.op==='menu'){clearTimeout(timer);kill=null;resolve(null)}
        }catch{
          if(manual)own.postMessage({call:data.call,reply:{error:'unavailable'}})
          fail('network')
        }
      }
      frame.onload=()=>{
        if(epoch!==n||own!==port||framed!==frame)return
        frame.onload=null
        frame.contentWindow.postMessage(manual?'manual':'test','*',[pair.port2])
      }
      frame.srcdoc='<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'sha256-'+script+'\'; style-src \'sha256-'+style+'\'; form-action \'none\'; base-uri \'none\'"><style>'+css+'</style><body>'+markup+'<script>'+js+'</script></body></html>'
      stageBox.replaceChildren(frame);scale()
    })
  }
  async function run(row,n){
    const {job,interactive}=row
    const revision=['build','test'].includes(job.stage)?0:1
    try{
      if(['build','rebuild'].includes(job.stage)||interactive&&!artifact){
        const {files}=await request(job,'source')
        if(epoch!==n)return
        const a=await compile(files)
        if(epoch!==n)return
        if(a.hashes.output!==out[revision])throw Error('compiler')
        artifact=a
        if(!interactive){
          const result=await request(job,'built',{hashes:a.hashes})
          if(epoch===n)update(result.cafe)
          return
        }
      }
      if(interactive){
        await screen(job,768,true,n)
      }else if(['test','retest'].includes(job.stage)){
        const i=job.results.at(-1).screens.length
        if(!artifact||i>=3)throw Error('frame')
        const result=await screen(job,widths[i],false,n)
        if(epoch!==n)return
        const response=await request(job,'screen',{result})
        if(epoch===n)update(response.cafe)
      }
    }catch(e){
      if(epoch!==n)return
      if(job.active){
        const reason=['frame','compiler','timeout'].includes(e.message)?e.message:'network'
        await request(job,'error',{reason}).catch(()=>{})
      }
      if(epoch===n)$('cafeNote').textContent=t('Unable to complete the browser test.','브라우저 검사를 완료할 수 없습니다.')
    }
  }
  async function decide(decision){
    if(busy||!current)return
    busy=true
    try{
      if(decision!=='approve')clear()
      const res=decision==='revoke'?await api('cafe',{decision}):await request(current.job,decision)
      update(res.cafe)
    }catch{phase='';$('cafeNote').textContent=t('Check your connection.','연결 상태를 확인하세요.')}
    finally{busy=false}
  }
  $('cafeGrant').onclick=()=>decide('approve')
  $('cafeStop').onclick=()=>decide('stop')
  $('cafeRevoke').onclick=()=>decide('revoke')
  function update(row){
    if(!row||!row.job&&(!row.granted||row.deviceApproval)){if(current)reset();return}
    const {granted,job}=row
    const stage=job?.stage??'idle',results=job?.results??[],screens=results.at(-1)?.screens??[]
    if(job?.id===current?.job?.id&&job?.changed<current?.job?.changed)return
    const key=[job?.id,stage,screens.length,granted,row.interactive].join('/')
    if(key===phase){show('cafeRevoke',granted&&!row.deviceApproval);return}
    if(job?.id!==current?.job?.id||['waiting','build','rebuild'].includes(stage))artifact=null
    clear();phase=key;current=row
    show('cafeLab',true)
    const titles={idle:t('Ready for a test','주문 앱 검사 대기'),waiting:t('Build a pickup shop here','이 기기에서 주문 웹앱 빌드'),
      build:t('Compiling TypeScript on this device','이 기기에서 TypeScript 컴파일 중'),
      test:t('Testing the first build','첫 빌드 화면 검사 중'),repairing:t('Fixing the cart and mobile layout','수량 계산과 모바일 화면 수정 중'),
      rebuild:t('Rebuilding on this device','이 기기에서 수정본 빌드 중'),retest:t('Checking the repaired shop','수정본 화면 재검사 중'),
      verified:t('All 36 checks passed','36개 검사 모두 통과'),revoked:t('Approval revoked','자동 실행 해제됨')}
    $('cafeTitle').textContent=titles[stage]??t('Test stopped','검사 중단')
    $('cafeNote').textContent=stage==='waiting'?t('Allow repeat tests of this sample shop. No payments, personal files or screen recording. Only test metrics and demo orders go back.',
      '이 브라우저에서 주문 예제의 빌드와 재검사를 반복 허용합니다. 결제나 개인 화면 녹화 없이 검사 수치와 예제 주문만 전송합니다.'):
      row.interactive?t('Try the shop below. No real payments.','아래에서 직접 주문해 보세요. 실제 결제는 없습니다.'):
      (job?.reason??t('Menu, cart, discount, order and receipt','메뉴 · 장바구니 · 쿠폰 · 주문 · 영수증'))
    show('cafeGrant',stage==='waiting'&&!granted)
    show('cafeStop',!!job?.active)
    show('cafeRevoke',granted&&!row.deviceApproval)
    $('cafeResults').textContent=results.map((r,i)=>'V'+(i+1)+'　'+widths.map((w,k)=>w+'px  '+(r.screens[k]?(12-r.screens[k].failed.length)+'/12':'…')).join('　·　')).join('\n')
    show('cafeResults',results.length>0)
    if(row.interactive||['build','rebuild','test','retest'].includes(stage))void run(row,epoch)
  }
  return {update,reset,frameVersion:3,get ordering(){return ordering}}
}
