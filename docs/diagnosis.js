'use strict'
// A small, offline k-nearest-neighbors model. The references below are synthetic.
// Inference is presentation-only. The agent never imports this file.
const diagnose = (() => {
  const references = []
  // Standardize amounts by the discount so unseen order sizes remain comparable.
  function features(d) {
    const phase = d.policy?.phase
    const stopped = d.state === 'unavailable'
    const event = stopped || phase === 'held' || phase === 'failed' ? 'stopped' : d.last?.kind
    return [
      d.state === 'offline', stopped, event === 'quote', event === 'stopped',
      event === 'quote' ? 'unknown' : d.policy?.reason ?? 'unknown', phase === 'held', phase === 'failed',
      event === 'quote' && Number.isFinite(d.last?.delta) ? d.last.delta : null, d.price === '12.50', Math.min(1,(d.failures ?? 0)/10)
    ]
  }
  const learn = (label, d) => references.push({ label, x:features(d) })
  for (const reason of ['signal','error','exit','timeout','drill',undefined]) {
    for (const state of ['unavailable','online']) {
      const sample = { state, last:{kind:'stopped'}, price:state === 'online' ? '12.50' : null }
      for (const phase of (state === 'online' ? ['verified'] : ['held','failed','pending'])) {
        const label = phase === 'held' ? 'repeat' : phase === 'failed' ? 'verification'
          : reason === 'drill' ? 'exercise' : reason === 'timeout' ? 'slow' : 'worker'
        for (const failures of [1,3,10]) learn(label,{...sample,failures,policy:{reason,phase}})
      }
    }
  }
  for (const kind of ['quote','stopped',undefined]) learn('link',{state:'offline',last:{kind}})
  for (const subtotal of [450,1100,2300]) {
    for (const off of [50,120,300]) {
      const expected = subtotal-off
      for (const [label,actual] of [['sign',subtotal+off],['missing',subtotal],['double',subtotal-2*off]]) {
        learn(label,{state:'online',price:'12.50',failures:Math.round(subtotal/225),last:{kind:'quote',delta:(actual-expected)/off}})
      }
    }
  }
  const weights = [10,1,6,2,4,8,8,1,0.15,0.05]
  function distance(a,b) {
    return a.reduce((sum,v,i) => {
      const gap = v === b[i] ? 0 : typeof v === 'number' && typeof b[i] === 'number' ? (v-b[i])**2 : 1
      return sum + gap*weights[i]
    },0)
  }
  return d => {
    if (d.state === 'waiting' || d.state === 'idle' && !d.last) return 'none'
    if (d.state === 'online' && !d.last && d.policy?.phase !== 'failed') return 'none'
    if (d.state === 'online' && d.last?.kind === 'other' && d.policy?.phase !== 'failed') return 'unknown'
    if (d.state === 'unavailable' && !d.policy?.reason && !d.recovery && d.last?.kind !== 'stopped') return 'unknown'
    const x = features(d)
    const neighbors = references.map(r=>({label:r.label,loss:distance(r.x,x)}))
      .sort((a,b)=>a.loss-b.loss).slice(0,3)
    const best = neighbors[0]
    const ambiguous = references.some(r=>r.label !== best.label && distance(r.x,x) <= best.loss + 0.01)
    if (ambiguous || best.loss > 0.26 || neighbors.filter(n=>n.label===best.label).length < 2)
      return d.last?.kind === 'quote' ? 'pricing' : 'unknown'
    return best.label
  }
})()
