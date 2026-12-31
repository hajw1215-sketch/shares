// A repair can choose one of two renderer policies. No executable model output.
export function inspect(m,mode){
  if(!m||Object.keys(m).sort().join()!=='buffer,edge,target'||!Number.isInteger(m.target)||m.target<320||m.target>3840||
    !['fixed','fit'].includes(mode)||m.buffer!==(mode==='fit'?m.target:1024)||m.edge!==(m.buffer>=m.target))
    throw Error('Invalid pass observation')
  return {target:m.target,buffer:m.buffer,edge:m.edge,passed:m.edge&&m.buffer===m.target}
}
export async function pickPolicy(engine,first,signal){
  const local=engine?.list?.find(p=>p.id==='llama'&&!p.cloud&&!p.image)
  if(local){
    try{
      const input='Repair the boarding pass. A canvas needs a backing width equal to the target width. Current mode fixed uses 1024. Measured target '+first.target+
        ', buffer '+first.buffer+', right edge visible '+first.edge+'. Which mode avoids clipping and empty space at every size? fixed = 1024 always, fit = actual target width. Respond with JSON containing mode.'
      const {text}=await engine.prepare({provider:local.id,input,mode:'chat',lang:'en'})(AbortSignal.any([signal,AbortSignal.timeout(45000)]))
      const answer=JSON.parse(text)
      signal.throwIfAborted()
      if(answer?.mode==='fit'&&Object.keys(answer).length===1)return {mode:'fit',method:'local-model'}
    }catch{signal.throwIfAborted()}
  }
  return {mode:'fit',method:'rule'}
}
