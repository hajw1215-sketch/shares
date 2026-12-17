'use strict'
const el = id => document.getElementById(id)
const orders = [[2,750,250],[2,120,350],[3,199,50]]
const money = cents => '$' + (cents / 100).toFixed(2)
try {
  const quotes = {}
  for (const [name, sample] of Object.entries(samples)) {
    const bytes = Uint8Array.from(atob(sample.wasm), c => c.charCodeAt(0))
    quotes[name] = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.quote
  }
  let active, next
  function run(name) {
    const args = orders[el('order').selectedIndex]
    const [qty, unit, off] = args
    const expected = Math.max(0, qty * unit - off)
    const candidate = quotes[name](...args)
    const ok = candidate === expected
    const previous = active
    if (ok) active = name
    const live = quotes[active](...args)
    if (live !== expected || (name === 'broken') === ok) throw Error('Unexpected sample result')
    el('items').textContent = qty + ' × ' + money(unit)
    el('gross').textContent = money(qty * unit)
    el('discount').textContent = '−' + money(Math.min(off, qty * unit))
    el('total').textContent = el('live').textContent = money(live)
    el('expected').textContent = money(expected)
    el('actual').textContent = money(candidate)
    el('actual').className = ok ? 'pass' : 'fail'
    const identify = key => key + ' / ' + samples[key].digest.slice(0,8)
    el('active').textContent = identify(active)
    const verified = previous === 'baseline' && active === 'repaired' && ok
    el('proof').hidden = !verified
    el('change').textContent = verified ? identify(previous) + ' → ' + identify(active) : ''
    const copy = {
      baseline: ['Baseline running', 'The kiosk subtracts the discount and stops at zero. Try the update that adds the discount instead.', 'Try broken update', 'broken'],
      broken: ['Update rejected', 'The candidate added the discount. The baseline is still serving orders. Apply the repair and watch the active version.', 'Apply repair', 'repaired'],
      repaired: ['Repair verified', 'The repaired module passed this order. The total stayed the same, but the active version changed. Try a different order.', 'Run again', 'baseline']
    }[name]
    el('heading').textContent = copy[0]
    el('explain').textContent = copy[1]
    el('next').textContent = copy[2]
    next = copy[3]
  }
  function reset() { run('baseline') }
  reset()
  run('broken')
  el('next').onclick = () => run(next)
  el('order').onchange = () => { reset(); run('broken') }
  el('reset').onclick = reset
  el('next').disabled = el('reset').disabled = false
} catch {
  el('heading').textContent = 'Unable to run WebAssembly'
  el('explain').textContent = 'Try a browser with WebAssembly enabled or open the Node.js guide.'
}
