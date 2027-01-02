'use strict'
function workspacePanel({$,show,t,api}){
 let task,worker,seen,active=false,approved=false
 const say=text=>{$('wsNote').textContent=text}
 // Keep the trusted compiler warm across snapshots. Dispose each app VM.
 let warming,ready=false,retryAt=0,failures=0
 const stop=()=>{task=null;ready=false;worker?.terminate();worker=null;warming=null}
 function warm(){
  if(ready||warming||!approved||Date.now()<retryAt)return
  const cycle={}
  warming=cycle
  void (async()=>{
   try{
    const w=worker??=new Worker('/workspace-worker.js')
    const reply=await ask(w,{op:'reset'})
    if(warming!==cycle||worker!==w||!approved)return
    if(!reply.ready)throw Error('compiler')
    failures=0;retryAt=0;ready=true
   }catch{
    if(warming!==cycle)return
    retryAt=Date.now()+Math.min(60000,2000*2**Math.min(failures++,5))
    stop()
   }finally{if(warming===cycle)warming=null}
  })()
 }
 const draw=(canvas,files,result)=>{
  const title=files['event.ts']?.match(/^export const title = "([A-Z ]{1,18})"\s*$/)?.[1]
  if(!title||!Number.isInteger(result)||result<=0||result>400)return null
  const stats=festivalPoster(canvas,{title,cell:result})
  return capture(canvas,stats)
 }
 function chart(canvas,values){
  canvas.width=416;canvas.height=520
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#132742';ctx.fillRect(0,0,416,520)
  ctx.fillStyle='#fff7d5';ctx.font='bold 22px Arial';ctx.fillText('ShareS   /   Layout check',24,50)
  values.slice(0,6).forEach((n,i)=>{
   ctx.fillStyle='#244668';ctx.fillRect(24,82+68*i,368,34)
   ctx.fillStyle='#a5f5cb';ctx.fillRect(24,82+68*i,Math.max(-416,Math.min(n,416)),34)
  })
  return capture(canvas,null)
 }
 function layout(canvas,values,layers){
  if(!Array.isArray(layers)||layers.length>64)throw Error('layout')
  canvas.width=416;canvas.height=520
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,416,520)
  const px=n=>{
    const v=typeof n==='string'&&/^\$\d{1,3}$/.test(n)?values[Number(n.slice(1))]:n
    if(!Number.isSafeInteger(v))throw Error('layout value')
    return Math.max(-4096,Math.min(4096,v))
  }
  for(const [kind,color,x,y,w,h] of layers){
    if(typeof color!=='string'||!/^#[a-f0-9]{6}$/i.test(color))throw Error('color')
    ctx.fillStyle=color
    if(kind==='rect')ctx.fillRect(px(x),px(y),px(w),px(h))
    else if(kind==='text'&&typeof h==='string'&&h.length<=48){
      ctx.font='bold '+Math.max(8,Math.min(96,px(w)))+'px Arial, sans-serif'
      ctx.fillText(h,px(x),px(y))
    }else throw Error('layout primitive')
  }
  return capture(canvas,null)
 }
 function capture(canvas,stats){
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
  let phase='receive',finished=false
  try{
   const m=await send('take')
   valid()
   if(m.view!=='react'&&typeof ShareSOrbit!=='undefined')ShareSOrbit.reset()
   const lab=m.view==='lab'
   if(!lab)show('wsLab',false)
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
   const w=worker
   const modified=await ask(w,{op:lab?'lab-edit':'edit',flow:m.flow,files:prev.files,edit:m.edit,entry:m.entry,cases:m.cases})
   valid()
   await disk('working',{files:modified.files,id:job.id})
   const snapshot=await disk('working')
   valid()
   if(snapshot.id!==job.id)throw Error('wrong version')
   $('wsDiff').textContent=m.edit?m.edit.file+'  /  '+m.edit.line+'\n− '+m.edit.before+'\n+ '+m.edit.after:Object.keys(snapshot.files).join('  ')
   await send('saved',{source:modified.source})
   phase='build'
   valid()
   const built=await ask(w,{op:lab?'lab-build':'build',files:snapshot.files})
   await send('built',built)
   phase='run'
   valid()
   const {values}=lab?{values:[]}:await ask(w,{op:'run'})
   valid()
   let reaction
   if(lab)reaction=await reactLab($('wsLab'),m.steps,label=>ask(w,{op:'lab-click',label}),valid)
   if(m.view==='react'){
     phase='react'
     reaction=await ShareSOrbit.perform($('wsReact'),{id:job.id,parent:m.parent,button:m.button,source:built.source,valid,
       price:async(price,count)=>{valid();return (await ask(w,{op:'quote',price,count})).total}})
   }
   const poster=reaction?capture(reaction.canvas,null):m.view==='canvas'?layout($('wsImage'),values,m.layers):m.view==='bars'?chart($('wsImage'),values):job.name==='Afterglow'?draw($('wsImage'),snapshot.files,values[0]):null
   show('wsImage',!!poster&&!reaction)
   if(poster?.stats)$('wsDiff').textContent+='\n'+poster.stats.titleWidth+' px / '+poster.stats.safeWidth+' px'
   phase='receipt'
   if(!(await ask(w,{op:'reset'})).ready)throw Error('compiler or runtime')
   valid()
   await send('result',{values,digest:built.digest,preview:poster?.img,interaction:reaction?.interaction})
   valid()
   $('wsDownload').onclick=()=>{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify(snapshot.files,null,2)],{type:'application/json'}))
    a.download=job.name+'-sources.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
   }
   show('wsDownload',true);finished=true
  }catch(error){
   if(task===key){
    if(error?.message==='worker unavailable')phase='worker'
    if(error?.message==='compiler or runtime')phase='compiler'
    if(error?.message==='worker timeout')phase='timeout'
    say(t('Stopped at ','실행 중단 · ')+phase)
    await send('cancel',{reason:phase}).catch(()=>{})
   }
  }finally{if(task===key){if(finished)task=null;else stop()}}
 }
 const update=row=>{
  show('wsCard',!!row)
  if(!row?.allowed&&$('wsLab')){$('wsLab').replaceChildren();show('wsLab',false)}
  if(!row?.allowed&&typeof ShareSOrbit!=='undefined')ShareSOrbit.reset()
  if(!row){stop();approved=false;return}
  approved=row.allowed
  show('wsOn',!approved);show('wsOff',approved)
  const j=row.job
  if(!approved){stop();say(t('Waiting for workspace permission.','워크스페이스 허용 대기 중'));show('wsImage',false);show('wsDownload',false);$('wsDiff').textContent='';return}
  if(!task){
   warm()
   if(!ready){
    say(warming?t('Starting compiler…','실행기 준비 중…'):t('Compiler unavailable. Retrying automatically.','실행기 응답 없음 · 자동 재시도 중'))
    return
   }
  }
  if(!j){say(t('Ready for a TypeScript project.','TypeScript 프로젝트 수신 대기 중'));return}
  const step={offered:'프로젝트 수신',editing:'소스 수정',building:'빌드',running:'실행',repairing:'메인 PC의 AI가 수정 중',patching:'수정안 검증',captured:'화면 전달 완료',verified:'재검증 통과',failed:'실패',cancelled:'중단'}
  say(j.name+' · '+t(j.stage,step[j.stage]||j.stage)+(j.passed!=null?' · '+j.passed+' / '+j.total:''))
  if(j.stage==='offered'&&seen!==j.id+'-'+j.rev)void execute(j)
  if(!j.active&&task)stop()
 }
 for(const [id,enable] of [['wsOn',true],['wsOff',false]])$(id).onclick=async()=>{
  if(active)return
  active=true
  if(!enable){stop();approved=false}
  try{update(await api('workspaceAccess',{enable,policy:'isolated-ts-v1'}))}
  catch{say(t('Could not change permission.','권한 변경 실패'))}
  finally{active=false}
 }
 return {recover:warm,get runner(){return ready?'ready':warming?'starting':'waiting'},flow:1,lab:typeof reactLab==='function',react:typeof orbitVersion==='string'?orbitVersion:null,canvas:true,charts:true,update,reset(){update(null)}}
}
