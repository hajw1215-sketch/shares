'use strict'
const el = id => document.getElementById(id)
const orders = [[2,750,250],[2,120,350],[3,199,50],[2,750,0]]
const money = cents => '$' + (cents / 100).toFixed(2)
try {
  const quotes = {}
  for (const [name, sample] of Object.entries(samples)) {
    const bytes = Uint8Array.from(atob(sample.wasm), c => c.charCodeAt(0))
    quotes[name] = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.quote
  }
  let active, next
  function run(name) {
    // A passing receipt can hide a broken release. Gate the switch on every order.
    const selected = el('order').selectedIndex
    const [qty, unit, off] = orders[selected]
    const checks = orders.map(([q, u, d]) => ({
      expected: Math.max(0, q * u - d), candidate: quotes[name](q, u, d)
    }))
    const passed = checks.filter(c => c.expected === c.candidate).length
    const ok = passed === orders.length
    const previous = active
    if (ok) active = name
    for (const [i, item] of checks.entries()) {
      item.live = quotes[active](...orders[i])
      if (item.live !== item.expected) throw Error('Unexpected live result')
      const key = 'abcd'[i]
      const match = item.candidate === item.expected
      el('row'+key).className = i === selected ? 'selected' : ''
      el('want'+key).textContent = money(item.expected)
      el('got'+key).textContent = (match ? '✓ ' : '× ') + money(item.candidate)
      el('got'+key).className = match ? 'pass' : 'fail'
      el('live'+key).textContent = money(item.live)
    }
    const { expected, candidate, live } = checks[selected]
    el('ticket').textContent = 'ORDER 0' + (42 + selected)
    el('score').textContent = passed + '/' + orders.length + ' passed'
    el('score').className = ok ? 'pass' : 'fail'
    el('reason').textContent = ok
      ? 'Every live result matches the expected total. Compare the build IDs to see which module ran.'
      : 'Order 045 passes even with the bug. Adding or subtracting zero gives the same price. The other three orders block this update.'
    el('items').textContent = qty + ' × ' + money(unit)
    el('gross').textContent = money(qty * unit)
    el('discount').textContent = '−' + money(Math.min(off, qty * unit))
    el('total').textContent = el('live').textContent = money(live)
    el('expected').textContent = money(expected)
    el('actual').textContent = money(candidate)
    el('actual').className = candidate === expected ? 'pass' : 'fail'
    const identify = key => key + ' / ' + samples[key].digest.slice(0,8)
    el('active').textContent = identify(active)
    el('builds').textContent = 'Candidate  ' + identify(name) + '   ·   Live  ' + identify(active)
    const verified = previous === 'baseline' && active === 'repaired' && ok
    el('proof').hidden = !verified
    el('change').textContent = verified ? identify(previous) + ' → ' + identify(active) : ''
    const copy = {
      baseline: ['Baseline running', 'The kiosk subtracts the discount and stops at zero. Try the update that adds the discount instead.', 'Try broken update', 'broken'],
      broken: ['Update rejected', candidate === expected
        ? 'This order passed, but three discounted orders failed. The baseline is still running.'
        : 'The candidate added the discount. Three orders failed, so the baseline is still running.', 'Apply repair', 'repaired'],
      repaired: ['Repair verified', 'The repaired module passed all four orders. The total stayed the same, but the active version changed. Try a different order.', 'Run again', 'baseline']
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
