import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { compileWat } from '../developer/wat.mjs'

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8')
const bundle = await read('docs/modules.js')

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
  const html = await read('docs/index.html')
  const elements = Object.fromEntries([...html.matchAll(/ id="([a-z]+)"/g)].map(m => [m[1],{}]))
  const { order, next, reset, active, total, actual } = elements
  order.selectedIndex = 0
  runInNewContext(bundle + '\n' + await read('docs/demo.js'), {
    document: { getElementById: id => elements[id] }, atob
  })
  assert.equal(actual.textContent, '$17.50')
  for (const [i, price, wrong] of [[0,'$12.50','$17.50'],[1,'$0.00','$5.90'],[2,'$5.47','$6.47']]) {
    order.selectedIndex = i
    order.onchange()
    assert.equal(actual.textContent, wrong)
    assert.equal(elements.proof.hidden, true)
    assert.equal(total.textContent, price)
    assert.match(active.textContent, /^baseline /)
    next.onclick()
    assert.match(active.textContent, /^repaired /)
    assert.equal(elements.proof.hidden, false)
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
