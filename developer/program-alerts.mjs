// Independent of dashboard visitors. Only opted-in chat transports receive
// program names. A lost agent or an unknown result never clears a failure.
export function programAlerts(device,notify) {
  const states=new Map()
  const send=notify?.program
  let queue=Promise.resolve(),pending=0
  function sample(rows) {
    if (!send || !Array.isArray(rows)) return
    for (const name of states.keys()) if (!rows.some(r=>r.name===name)) states.delete(name)
    for (const row of rows) {
      if (row.count===null && row.service!=='missing') continue
      const prior=states.get(row.name)
      const pressure=row.vitals?.pressure
      const fault=['missing','paused'].includes(row.service)?row.service:!row.count?
        (['held','retry'].includes(row.restart)?row.restart:'stopped'):row.hung?'hung':
        ['cpu','memory','both'].includes(pressure)?pressure:null
      if ((prior?.fault??null)===fault) continue
      const at=Date.now()
      const state={fault,since:prior?.fault?prior.since:at,delivery:'queued'}
      states.set(row.name,state)
      if (pending>=16) {state.delivery='failed';continue}
      pending++
      const event={device,at,kind:'program',program:row.name,change:fault??'recovered',ms:fault?null:at-state.since}
      queue=queue.then(async()=>{
        try {
          state.channels=await send(event)
          state.delivery=Object.values(state.channels).every(v=>v==='sent')?'sent':'failed'
        } catch { state.delivery='failed' }
        finally { pending-- }
      })
    }
  }
  return {sample,view(rows){return rows.map(r=>{
    const state=states.get(r.name)
    return {...r,delivery:state?.delivery??(send?'ready':'off'),channels:state?.channels}
  })},drain:()=>queue}
}
