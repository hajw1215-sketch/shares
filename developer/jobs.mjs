import {makePoster} from './hostPoster.mjs'
import {randomUUID} from 'node:crypto'
const check=x=>{if(!x)throw Error('Unavailable')}
const pending=j=>['queued','running'].includes(j.state)

// One worker across all field sessions. Jobs and results are never persisted.
// A room object is unique to one connection, including a remembered browser.
export function jobs({engine,now,device,log,active}){
  const rows=new Map(),receivers=new Map(),displays=new Map()
  let running=false,credits=20
  const all=()=>[...rows.values()]
  const allowed=(r,p)=>{const d=device(r);return d?.ai&&(p!=='openai'||d.cloud===true)}
  function cancel(j){
    if(!pending(j))return
    j.state='cancelled'
    j.abort.abort()
    delete j.execute
  }
  function forget(j){cancel(j);rows.delete(j.id)}
  function refresh(){
    for(const j of rows.values()){
      if(!allowed(j.room,j.provider)||!pending(j)&&now()-j.at>900000)forget(j)
    }
    for(const r of displays.keys())if(!allowed(r))displays.delete(r)
    for(const r of receivers.keys())if(!allowed(r))receivers.delete(r)
  }
  function trim(r){
    const done=all().filter(j=>!pending(j)&&j.room===r)
    while(done.length>6)forget(done.shift())
    const saved=all().filter(j=>!pending(j))
    while(saved.length>32)forget(saved.shift())
  }
  async function drain(){
    if(running)return
    running=true
    try{
      for(;;){
        refresh()
        const j=all().find(x=>x.state==='queued')
        if(!j)return
        j.state='running'
        j.started=now()
        try{
          await log(j.owner,'job-'+j.mode,j.room.id,'started')
          check(await active()&&(!j.host||await j.valid())&&allowed(j.room,j.provider)&&!j.abort.signal.aborted)
          const execute=j.execute
          delete j.execute
          const result=await execute(j.abort.signal)
          check(await active()&&(!j.host||await j.valid())&&allowed(j.room,j.provider)&&!j.abort.signal.aborted)
          j.result=result
          j.state='done'
        }catch{
          if(!j.abort.signal.aborted)j.state='failed'
        }finally{
          delete j.execute
          delete j.valid
          delete j.preview
          j.at=now()
          trim(j.room)
          await log(j.owner,'job-'+j.mode,j.room.id,j.state).catch(()=>{})
        }
      }
    }finally{running=false}
  }
  function summary(j){
    const {id,mode,provider,state,from}=j
    return {id,mode,provider,state,from,host:j.host,shown:j.shown,elapsed:Math.max(0,(pending(j)?now():j.at)-(j.started??j.at)),
      position:state==='queued'?all().filter(pending).indexOf(j)+1:0}
  }
  function admin(owner,id){
    refresh()
    if(id){
      const j=rows.get(id)
      check(j&&j.owner===owner&&pending(j))
      cancel(j);trim(j.room)
    }
    return all().filter(j=>j.owner===owner).map(j=>({...summary(j),label:device(j.room).label})).reverse()
  }
  function status(r){
    refresh()
    const d=device(r)
    if(!d?.ai)return
    return {display:displays.has(r),providers:engine.list.filter(p=>!p.cloud||d.cloud===true),
      jobs:all().filter(j=>j.room===r).map(j=>({...summary(j),preview:j.state==='running'?j.preview:undefined})).reverse(),receiving:receivers.has(r),
      peers:[...receivers].filter(([other])=>r!==other&&device(other)?.owner===d.owner)
        .map(([other,id])=>({id,label:device(other).label}))}
  }
  function display(r){return allowed(r)?displays.get(r):undefined}
  function dispatch(r,data,valid){
    refresh()
    const d=device(r),mode=data.mode
    check(d?.ai&&display(r)&&display(r)===data.grant)
    check(['poster','draft','summary','translate','rewrite','image'].includes(mode))
    check(all().filter(pending).length<12&&all().filter(j=>j.room===r&&pending(j)).length<2&&
      now()-(r.lastSubmit??-Infinity)>=1500)
    const provider=engine.list.find(p=>!p.cloud&&!!p.image===(mode==='image'))?.id
    check(provider)
    const id=randomUUID()
    let execute
    if(mode==='poster'){
      execute=async signal=>({poster:await makePoster({},art=>{
        const j=rows.get(id)
        if(j&&j.state==='running'&&!signal.aborted)j.preview=art
      },signal,engine)})
    }else{
      execute=engine.prepare({provider,mode,input:data.input,lang:data.lang},false)
    }
    r.lastSubmit=now()
    rows.set(id,{id,room:r,owner:d.owner,host:true,valid,mode,provider,execute,abort:new AbortController(),at:now(),state:'queued'})
    void drain()
    return {id}
  }
  async function action(r,data){
    refresh()
    const {action,id,mode,provider}=data,d=device(r)
    check(d?.ai)
    if(action==='display'){
      check(typeof data.enable==='boolean')
      if(data.enable){
        if(!displays.has(r))displays.set(r,randomUUID())
      }else{
        displays.delete(r)
        for(const j of rows.values())if(j.room===r&&j.host)forget(j)
      }
      return {ok:true}
    }
    if(action==='submit'){
      check(allowed(r,provider)&&all().filter(pending).length<12&&
        all().filter(j=>j.room===r&&pending(j)).length<2&&now()-(r.lastSubmit??-Infinity)>=1500)
      const execute=engine.prepare(data,d.cloud===true)
      if(provider==='openai'){check(credits>0);credits--}
      const id=randomUUID()
      r.lastSubmit=now()
      rows.set(id,{id,room:r,owner:d.owner,mode,provider,execute,abort:new AbortController(),at:now(),state:'queued'})
      void drain()
      return {id}
    }
    if(action==='receive'){
      if(data.enable===true)receivers.set(r,randomUUID())
      else receivers.delete(r)
      return {ok:true}
    }
    const j=rows.get(id)
    check(j&&j.room===r)
    if(action==='cancel'){cancel(j);trim(r);return {ok:true}}
    if(action==='delete'){forget(j);return {ok:true}}
    check(j.state==='done')
    if(action==='shown'){
      check(j.host&&display(r))
      if(!j.shown){
        j.shown=true
        await log(d.owner,'host-display',d.id,'shown')
      }
      return {ok:true}
    }
    if(action==='result')return j.result
    check(action==='send'&&!j.host&&!j.from&&typeof data.peer==='string')
    const target=[...receivers].find(([,key])=>key===data.peer)?.[0]
    check(target&&target!==r&&device(target)?.owner===d.owner&&allowed(target)&&!j.shared)
    j.shared=true
    await log(d.owner,'share-result',target.id,'requested')
    check(await active()&&receivers.get(target)===data.peer&&device(target)?.owner===d.owner&&allowed(target)&&
      rows.get(id)===j&&allowed(r,j.provider))
    const copy=randomUUID()
    rows.set(copy,{id:copy,room:target,owner:d.owner,from:d.label,mode:j.mode,provider:'shared',
      state:'done',at:now(),result:j.result})
    trim(target)
    return {ok:true}
  }
  return {admin,action,status,refresh,dispatch,display,drop(r){
    displays.delete(r)
    receivers.delete(r)
    for(const j of rows.values())if(j.room===r)forget(j)
  }}
}
