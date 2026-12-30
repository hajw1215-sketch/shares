'use strict'
function workspacePanel({$,show,t,api}){
 let task,worker,seen,active=false,approved=false
 const say=text=>{$('wsNote').textContent=text}
 const stop=()=>{task=null;worker?.terminate();worker=null}
 const draw=(canvas,files,result)=>{
  const title=files['event.ts']?.match(/^export const title = "([A-Z ]{1,18})"\s*$/)?.[1]
  if(!title||!Number.isInteger(result)||result<=0||result>400)return null
  const stats=festivalPoster(canvas,{title,cell:result})
  const thumb=document.createElement('canvas')
  thumb.width=416;thumb.height=520
  const ctx=thumb.getContext('2d')
  ctx.imageSmoothingQuality='high';ctx.drawImage(canvas,0,0,416,520)
  for(const q of [.89,.78,.64,.46,.32]){
    const img=thumb.toDataURL('image/webp',q)
    if(img.startsWith('data:image/webp;')&&img.length<=22000)return {img,stats}
  }
  return null
 }
 function disk(key,value){
  return new Promise((resolve,reject)=>{
   const req=indexedDB.open('shares-ts-workspace',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('versions')
   req.onerror=()=>reject(Error('storage'))
   req.onsuccess=()=>{
    const db=req.result,tx=db.transaction('versions',value?'readwrite':'readonly'),store=tx.objectStore('versions')
    const op=value?store.put(value,key):store.get(key)
    tx.oncomplete=()=>{db.close();resolve(op.result)}
    tx.onabort=()=>{db.close();reject(Error('storage'))}
   }
  })
 }
 function ask(w,data){
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('worker timeout')),25000)
   w.onerror=()=>{clearTimeout(timer);reject(Error('worker unavailable'))}
   w.onmessage=({data})=>{clearTimeout(timer);data.error?reject(Error('compiler or runtime')):resolve(data)}
   w.postMessage(data)
  })
 }
 async function execute(job){
  const key=job.id+'-'+job.rev
  seen=key;task=key
  const valid=()=>{if(task!==key||!approved)throw Error('cancel')}
  const send=(op,row={})=>{valid();return api('workspace',{id:job.id,rev:job.rev,op,...row})}
  let phase='receive'
  try{
   const m=await send('take')
   valid()
   phase='storage'
   const prev=job.rev?await disk('working'):{files:m.files,id:job.id}
   if(prev.id!==job.id)throw Error('wrong revision')
   const base=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(prev.files)))
   if(Array.from(new Uint8Array(base),n=>n.toString(16).padStart(2,'0')).join('')!==m.base)throw Error('source changed')
   valid()
   if(!job.rev){
     show('wsImage',false);show('wsDownload',false)
     await disk('original',{files:prev.files,id:job.id})
   }
   phase='edit'
   const w=worker=new Worker('/workspace-worker.js')
   const modified=await ask(w,{op:'edit',files:prev.files,edit:m.edit,entry:m.entry,cases:m.cases})
   valid()
   await disk('working',{files:modified.files,id:job.id})
   const snapshot=await disk('working')
   valid()
   if(snapshot.id!==job.id)throw Error('wrong version')
   $('wsDiff').textContent=m.edit?m.edit.file+'  /  '+m.edit.line+'\n− '+m.edit.before+'\n+ '+m.edit.after:Object.keys(snapshot.files).join('  ')
   await send('saved',{source:modified.source})
   phase='build'
   valid()
   const built=await ask(w,{op:'build',files:snapshot.files})
   await send('built',built)
   phase='run'
   valid()
   const {values}=await ask(w,{op:'run'})
   valid()
   const poster=job.name==='Afterglow'?draw($('wsImage'),snapshot.files,values[0]):null
   show('wsImage',!!poster)
   if(poster)$('wsDiff').textContent+='\n'+poster.stats.titleWidth+' px / '+poster.stats.safeWidth+' px'
   phase='receipt'
   await send('result',{values,digest:built.digest,preview:poster?.img})
   valid()
   $('wsDownload').onclick=()=>{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify(snapshot.files,null,2)],{type:'application/json'}))
    a.download=job.name+'-sources.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
   }
   show('wsDownload',true)
  }catch{
   if(task===key){
    say(t('Stopped at ','실행 중단 · ')+phase)
    await send('cancel',{reason:phase}).catch(()=>{})
   }
  }finally{if(task===key)stop()}
 }
 const update=row=>{
  show('wsCard',!!row)
  if(!row){stop();approved=false;return}
  approved=row.allowed
  show('wsOn',!approved);show('wsOff',approved)
  const j=row.job
  if(!approved){stop();say(t('Waiting for workspace permission.','워크스페이스 허용 대기 중'));show('wsImage',false);show('wsDownload',false);$('wsDiff').textContent='';return}
  if(!j){say(t('Ready for a TypeScript project.','TypeScript 프로젝트 수신 대기 중'));return}
  const step={offered:'프로젝트 수신',editing:'소스 수정',building:'빌드',running:'실행',repairing:'메인 PC의 AI가 수정 중',patching:'수정안 검증',verified:'재검증 통과',failed:'실패',cancelled:'중단'}
  say(j.name+' · '+t(j.stage,step[j.stage]||j.stage)+(j.passed!=null?' · '+j.passed+' / '+j.total:''))
  if(j.stage==='offered'&&seen!==j.id+'-'+j.rev)void execute(j)
  if(!j.active)stop()
 }
 for(const [id,enable] of [['wsOn',true],['wsOff',false]])$(id).onclick=async()=>{
  if(active)return
  active=true
  if(!enable){stop();approved=false}
  try{update(await api('workspaceAccess',{enable,policy:'isolated-ts-v1'}))}
  catch{say(t('Could not change permission.','권한 변경 실패'))}
  finally{active=false}
 }
 return {update,reset(){update(null)}}
}
