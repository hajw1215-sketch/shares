import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { compileWat } from '../developer/wat.mjs'
import { standalone } from '../tools/offline.mjs'

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8')
const bundle = await read('docs/modules.js')

test('the offline HTML embeds all assets and replays a misleading receipt', async () => {
  const page = await standalone('lab')
  assert.doesNotMatch(page, /<script src=|<link rel="stylesheet"|src="mark.svg"/)
  assert.ok(page.includes(await read('docs/demo.css')))
  assert.ok(page.includes('data:image/svg+xml;base64,'))
  const elements = Object.fromEntries([...page.matchAll(/ id="([a-z]+)"/g)].map(m => [m[1],{}]))
  elements.order.selectedIndex = 3
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1])
  assert.equal(scripts.length, 2)
  runInNewContext(scripts.join('\n'), { document: { getElementById: id => elements[id] }, atob })
  assert.equal(elements.score.textContent, '1/4 passed')
  assert.equal(elements.total.textContent, '$15.00')
  elements.next.onclick()
  assert.equal(elements.score.textContent, '4/4 passed')
  assert.equal(elements.total.textContent, '$15.00')
  assert.match(elements.active.textContent, /^repaired /)
})

test('browser samples match the WebAssembly examples and their payload hashes', async () => {
  const samples = JSON.parse(bundle.slice(bundle.indexOf('{')))
  for (const name of ['baseline', 'broken', 'repaired']) {
    const source = await read('examples/kiosk.' + name + '.wat')
    const compiled = await compileWat(source)
    assert.equal(compiled.template, 'wasm-v1:' + samples[name].wasm)
    assert.equal(compiled.digest, samples[name].digest)
  }
})

test('each kiosk order keeps the baseline, replays the repair and resets', async () => {
  const html = await read('docs/lab.html')
  const elements = Object.fromEntries([...html.matchAll(/ id="([a-z]+)"/g)].map(m => [m[1],{}]))
  const { order, next, reset, active, total, actual } = elements
  order.selectedIndex = 0
  runInNewContext(bundle + '\n' + await read('docs/demo.js'), {
    document: { getElementById: id => elements[id] }, atob
  })
  assert.equal(actual.textContent, '$17.50')
  for (const [i, price, wrong] of [[0,'$12.50','$17.50'],[1,'$0.00','$5.90'],[2,'$5.47','$6.47'],[3,'$15.00','$15.00']]) {
    order.selectedIndex = i
    order.onchange()
    assert.equal(actual.textContent, wrong)
    assert.equal(elements.proof.hidden, true)
    assert.equal(elements.score.textContent, '1/4 passed')
    assert.equal(elements.ticket.textContent, 'ORDER 0' + (42 + i))
    assert.equal(elements.gotd.textContent, '✓ $15.00')
    assert.equal(elements.gota.textContent, '× $17.50')
    assert.equal(elements.livea.textContent, '$12.50')
    assert.match(elements.builds.textContent, /broken .*Live  baseline/)
    assert.equal(elements['row' + 'abcd'[i]].className, 'selected')
    if (i === 3) {
      assert.equal(actual.className, 'pass')
      assert.equal(elements.heading.textContent, 'Update rejected')
      assert.match(elements.explain.textContent, /This order passed/)
    }
    assert.equal(total.textContent, price)
    assert.match(active.textContent, /^baseline /)
    next.onclick()
    assert.match(active.textContent, /^repaired /)
    assert.equal(elements.proof.hidden, false)
    assert.equal(elements.score.textContent, '4/4 passed')
    assert.match(elements.builds.textContent, /repaired .*Live  repaired/)
    for (const key of 'abcd') {
      assert.equal(elements['got'+key].textContent, '✓ ' + elements['want'+key].textContent)
      assert.equal(elements['live'+key].textContent, elements['want'+key].textContent)
    }
    assert.match(elements.change.textContent, /^baseline \/ [0-9a-f]{8} → repaired \/ [0-9a-f]{8}$/)
    assert.ok(elements.change.textContent.endsWith(active.textContent))
    assert.equal(total.textContent, price)
    assert.equal(actual.textContent, price)
    reset.onclick()
    assert.equal(elements.proof.hidden, true)
    assert.equal(elements.change.textContent, '')
    assert.match(active.textContent, /^baseline /)
    next.onclick()
    assert.equal(actual.textContent, wrong)
  }
})
