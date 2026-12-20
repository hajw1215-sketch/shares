// Exercise signed kiosk activation, rollback, logging, and serialized requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { signRelease, encodeMessage } from '../shared/protocol.mjs';
import { FieldAgent } from '../field/agent.mjs';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const packet = (revision, template) => signRelease(revision, template, privateKey);

test('healthy template survives a signed template rendering failure', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  assert.deepEqual(await agent.handle({ op: 'status' }), { ok: true, active: null, rendered: null });
  assert.deepEqual(await agent.handle({ op: 'release', packet: packet('good', 'Total {{total}}') }),
    { ok: true, active: 'good', rendered: 'Total 12.50' });
  assert.deepEqual(await agent.handle({ op: 'release', packet: packet('bad', 'Subtotal {{subtotal}}') }),
    { ok: false, active: 'good', rendered: 'Total 12.50', error: 'Release failed' });
  assert.deepEqual(await agent.handle({ op: 'status' }), { ok: true, active: 'good', rendered: 'Total 12.50' });
  const logs = await agent.handle({ op: 'logs' });
  assert.ok(logs.entries.some((entry) => entry.revision === 'bad' && entry.message.includes('subtotal')));
});

test('first failure, forged packet, and concurrent releases preserve state', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  const first = await agent.handle({ op: 'release', packet: packet('bad', '{{subtotal}}') });
  assert.equal(first.ok, false);
  assert.equal(first.active, null);
  assert.equal(first.rendered, null);
  const good = packet('one', '{{total}}');
  const forged = { ...packet('forged', '{{total}}'), template: '{{subtotal}}' };
  const results = await Promise.all([
    agent.handle({ op: 'release', packet: good }),
    agent.handle({ op: 'release', packet: forged }),
    agent.handle({ op: 'release', packet: packet('two', 'Paid {{total}}') }),
  ]);
  assert.deepEqual(results.map((result) => result.active), ['one', 'one', 'two']);
  assert.equal(results[1].ok, false);
  assert.deepEqual(await agent.handle({ op: 'status' }), { ok: true, active: 'two', rendered: 'Paid 12.50' });
});

test('status reads the child and forged input does not restart it', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  await agent.handle({ op: 'release', packet: packet('good', '{{total}}') });
  const child = agent.child;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill();
  await exited;
  assert.deepEqual(await agent.handle({ op: 'status' }), { ok: false, active: null, rendered: null, error: 'Kiosk unavailable' });
  const forged = { ...packet('bad', '{{total}}'), template: '{{subtotal}}' };
  const rejected = await agent.handle({ op: 'release', packet: forged });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.active, null);
  assert.equal(agent.child, child);
  assert.deepEqual(await agent.handle({ op: 'release', packet: packet('next', '{{total}}') }),
    { ok: true, active: 'next', rendered: '12.50' });
});

test('bounded logs fit the protocol with multibyte and escaped text', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  const digest = 'f'.repeat(64);
  for (let i = 0; i < 60; i++) agent.log('r'.repeat(64), 'abcde' + '😀한"\\\u0001'.repeat(300), digest);
  const result = await agent.handle({ op: 'logs' });
  assert.equal(result.entries.length, 50);
  assert.ok(Buffer.byteLength(encodeMessage(result)) <= 32769);
  for (const entry of result.entries) {
    assert.equal(entry.digest, digest);
    assert.equal(entry.revision.length, 64);
    assert.equal(Buffer.byteLength(JSON.stringify(entry.message)), 256);
  }
});

const QUOTE_PARAMS = [0x7f, 0x7f, 0x7f];
const MULTIPLY = [0x20, 0, 0x20, 1, 0x6c];
const SUBTRACT = [...MULTIPLY, 0x20, 2, 0x6b];
const CLAMPED = [1, 1, 0x7f, ...SUBTRACT,
  0x22, 3, 0x41, 0, 0x4a, 0x04, 0x7f, 0x20, 3, 0x05, 0x41, 0, 0x0b, 0x0b];

function quoteModule(body, { params = QUOTE_PARAMS, sections = [] } = {}) {
  const section = (id, bytes) => [id, bytes.length, ...bytes];
  const bytes = Buffer.from([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, [1, 0x60, params.length, ...params, 1, 0x7f]),
    ...section(3, [1, 0]),
    ...sections,
    ...section(7, [1, 5, ...Buffer.from('quote'), 0, 0]),
    ...section(10, [1, body.length, ...body]),
  ]);
  assert.ok(WebAssembly.validate(bytes));
  return 'wasm-v1:' + bytes.toString('base64');
}

test('WASM rejection preserves the live child and restores it after a killed child', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  const base = packet('quote-v1', quoteModule(CLAMPED));
  const bad = packet('quote-v2', quoteModule([0, ...MULTIPLY, 0x0b]));
  const live = { ok: true, active: base.revision, rendered: 'Total 12.50', digest: base.digest };
  assert.deepEqual(await agent.handle({ op: 'release', packet: base }), live);

  const previousChild = agent.child;
  assert.deepEqual(await agent.handle({ op: 'release', packet: bad }),
    { ...live, ok: false, error: 'Release failed' });
  assert.equal(agent.child, previousChild);
  assert.deepEqual(await agent.handle({ op: 'status' }), live);

  const exited = new Promise(resolve => previousChild.once('exit', resolve));
  previousChild.kill();
  await exited;
  assert.equal((await agent.handle({ op: 'status' })).ok, false);
  assert.deepEqual(await agent.handle({ op: 'release', packet: bad }),
    { ...live, ok: false, error: 'Release failed' });
  assert.notEqual(agent.child, previousChild);
  assert.deepEqual(await agent.handle({ op: 'status' }), live);

  const logs = await agent.handle({ op: 'logs' });
  assert.equal(logs.entries.length, 2);
  for (const entry of logs.entries) {
    assert.deepEqual(entry, {
      revision: bad.revision,
      message: 'Quote check failed: qty=2 unitCents=750 discountCents=250 expected=1250 actual=1500',
      digest: bad.digest,
    });
  }

  const result = await agent.handle({ op: 'test' });
  assert.equal(result.ok, true);
  assert.equal(result.active, base.revision);
  assert.equal(result.digest, base.digest);
  assert.equal(result.checks.length, 10);
  assert.ok(result.checks.some(check => check.qty === 0));
  assert.ok(result.checks.some(check => check.discountCents > check.qty * check.unitCents));
  for (const { qty, unitCents, discountCents, expected, actual } of result.checks) {
    assert.equal(expected, Math.max(0, qty * unitCents - discountCents));
    assert.equal(actual, expected);
  }
});

test('WASM checks exercise more cases than the displayed quote', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  const unclamped = packet('unclamped', quoteModule([0, ...SUBTRACT, 0x0b]));
  assert.equal((await agent.handle({ op: 'release', packet: unclamped })).active, null);
  assert.deepEqual((await agent.handle({ op: 'logs' })).entries, [{
    revision: unclamped.revision,
    message: 'Quote check failed: qty=2 unitCents=120 discountCents=350 expected=0 actual=-110',
    digest: unclamped.digest,
  }]);
  assert.deepEqual(await agent.handle({ op: 'status' }), { ok: true, active: null, rendered: null });
});

test('WASM with a wrong signature, memory, or a nonterminating quote fails without swapping workers', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  const base = packet('previous', quoteModule(CLAMPED));
  const live = await agent.handle({ op: 'release', packet: base });
  const previousChild = agent.child;
  const constant = [0, 0x41, 0, 0x0b];
  const wrongSignature = quoteModule(constant, { params: QUOTE_PARAMS.slice(0, 2) });
  const withMemory = quoteModule(constant, { sections: [5, 3, 1, 0, 1] });
  const loop = quoteModule([0, 0x03, 0x40, 0x0c, 0, 0x0b, 0x41, 0, 0x0b]);
  for (const [revision, module] of [['shape', wrongSignature], ['memory', withMemory], ['loop', loop]]) {
    assert.deepEqual(await agent.handle({ op: 'release', packet: packet(revision, module) }),
      { ...live, ok: false, error: 'Release failed' });
    assert.equal(agent.child, previousChild);
  }
  const { entries } = await agent.handle({ op: 'logs' });
  assert.match(entries[0].message, /signature/);
  assert.match(entries[1].message, /forbidden section/);
  assert.match(entries[2].message, /timeout/);
  assert.deepEqual(await agent.handle({ op: 'status' }), live);
});

test('queued release preconditions allow one writer and reject the stale candidate', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  const baseline = packet('first', quoteModule(CLAMPED));
  const other = packet('next', quoteModule(CLAMPED));
  const expectedActive = { revision: null, digest: null };
  const results = await Promise.all([
    agent.handle({ op: 'release', packet: baseline, expectedActive }),
    agent.handle({ op: 'release', packet: other, expectedActive }),
  ]);
  assert.equal(results[0].ok, true);
  assert.deepEqual(results[1], { ...results[0], ok: false, error: 'Active release changed' });
  assert.deepEqual(await agent.handle({ op: 'logs' }), { ok: true, entries: [] });
  assert.equal((await agent.handle({
    op: 'release', packet: other, expectedActive: { revision: baseline.revision, digest: other.digest },
  })).ok, true);
});

test('unmatched braces fail without rejecting a valid legacy template with balanced literals', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  const first = await agent.handle({ op: 'release', packet: packet('legacy', 'Total {USD} {{total}}') });
  assert.deepEqual(first, { ok: true, active: 'legacy', rendered: 'Total {USD} 12.50' });
  for (const template of ['Total {{total', 'Total {{total}', 'Total {{total}}}', 'Total }}', 'Total {']) {
    const response = await agent.handle({ op: 'release', packet: packet('broken', template) });
    assert.deepEqual(response, { ...first, ok: false, error: 'Release failed' });
  }
  const { entries } = await agent.handle({ op: 'logs' });
  assert.equal(entries.length, 5);
  assert.ok(entries.every(entry => entry.message === 'Unmatched template braces'));
});

function i32Const(value) {
  const bytes = [0x41];
  let more;
  do {
    const byte = value & 0x7f;
    value >>>= 7;
    more = value !== 0 || (byte & 0x40) !== 0;
    bytes.push(more ? byte | 0x80 : byte);
  } while (more);
  return bytes;
}

function quoteWithFailure(condition) {
  return quoteModule([
    1, 1, 0x7f, ...condition,
    0x04, 0x7f, 0x41, 0x7f, 0x05, ...CLAMPED.slice(3, -1), 0x0b, 0x0b,
  ]);
}

test('the sampled failure is replayed against candidates and the live quote', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  const baseline = packet('baseline', quoteModule(CLAMPED));
  const live = await agent.handle({ op: 'release', packet: baseline });
  const failsOnSampledCases = quoteWithFailure([
    0x20, 0, ...i32Const(6), 0x4e,
    0x20, 0, ...i32Const(100), 0x4c, 0x71,
  ]);
  const sampled = packet('sampled-failure', failsOnSampledCases);
  const failed = await agent.handle({ op: 'release', packet: sampled });
  assert.deepEqual(failed, { ...live, ok: false, error: 'Release failed' });

  const firstLog = (await agent.handle({ op: 'logs' })).entries.at(-1);
  const match = firstLog.message.match(/qty=(\d+) unitCents=(\d+) discountCents=(\d+) expected=(\d+) actual=-1$/u);
  assert.ok(match, firstLog.message);
  const [qty, unitCents, discountCents, expected] = match.slice(1).map(Number);
  const matchesFailedInput = check => check.qty === qty && check.unitCents === unitCents
    && check.discountCents === discountCents;
  const oldLiveTest = await agent.handle({ op: 'test' });
  assert.equal(oldLiveTest.active, baseline.revision);
  assert.deepEqual(oldLiveTest.checks.filter(matchesFailedInput),
    [{ qty, unitCents, discountCents, expected, actual: expected }]);

  const onlyFailsThatInput = quoteWithFailure([
    0x20, 0, ...i32Const(qty), 0x46,
    0x20, 1, ...i32Const(unitCents), 0x46, 0x71,
    0x20, 2, ...i32Const(discountCents), 0x46, 0x71,
  ]);
  const partial = await agent.handle({ op: 'release', packet: packet('partial-fix', onlyFailsThatInput) });
  assert.deepEqual(partial, { ...live, ok: false, error: 'Release failed' });
  assert.equal((await agent.handle({ op: 'logs' })).entries.at(-1).message, firstLog.message);

  const repaired = packet('corrected', quoteModule(CLAMPED));
  const deployed = await agent.handle({ op: 'release', packet: repaired });
  assert.equal(deployed.active, repaired.revision);
  const test = await agent.handle({ op: 'test' });
  assert.equal(test.ok, true);
  assert.equal(test.active, repaired.revision);
  assert.equal(test.digest, repaired.digest);
  assert.deepEqual(test.checks.filter(matchesFailedInput),
    [{ qty, unitCents, discountCents, expected, actual: expected }]);
});

test('a queued correction cannot use an older failure on the same live baseline', async (t) => {
  const agent = new FieldAgent(publicKey);
  t.after(() => agent.close());
  const baseline = packet('baseline', quoteModule(CLAMPED));
  const live = await agent.handle({ op: 'release', packet: baseline });
  const expectedActive = { revision: baseline.revision, digest: baseline.digest };
  const fixed = packet('corrected', quoteModule(CLAMPED));

  const a = packet('candidate-a', quoteModule([0, ...MULTIPLY, 0x0b]));
  const b = packet('candidate-b', quoteModule([0, ...SUBTRACT, 0x0b]));
  const repair = expectedFailure => agent.handle({
    op: 'release', packet: fixed, expectedActive, expectedFailure,
  });
  const failureA = { revision: a.revision, digest: a.digest };
  const failureB = { revision: b.revision, digest: b.digest };
  const stale = { ...live, ok: false, error: 'Quote failure changed' };
  assert.deepEqual(await repair(failureA), stale);

  assert.equal((await agent.handle({ op: 'release', packet: a, expectedActive })).ok, false);
  const [next, staleRepair] = await Promise.all([
    agent.handle({ op: 'release', packet: b, expectedActive }),
    repair(failureA),
  ]);
  assert.equal(next.error, 'Release failed');
  assert.deepEqual(staleRepair, stale);
  assert.deepEqual(await repair({ revision: a.revision, digest: b.digest }), stale);
  assert.deepEqual(await repair({ revision: b.revision, digest: a.digest }), stale);
  assert.deepEqual(await agent.handle({ op: 'status' }), live);
  assert.deepEqual((await agent.handle({ op: 'logs' })).entries.map(entry => entry.revision), [a.revision, b.revision]);

  assert.equal((await repair(failureB)).active, fixed.revision);
});

test('only the current stopped worker can be recovered, with a verified local payload', async t => {
  const agent = new FieldAgent(publicKey,{allowRecovery:true});
  t.after(()=>agent.close());
  const signed = packet('v1',quoteModule(CLAMPED));
  const request = {op:'release',packet:signed};
  const resume = incident => agent.handle({op:'resume',incident});
  const stop = async () => {
    const exited = new Promise(resolve => agent.child.once('exit',resolve));
    agent.child.kill();
    await exited;
    return (await agent.handle({op:'status'})).recovery;
  };
  const live = await agent.handle(request);
  assert.equal((await resume('missing')).ok,false);
  const first = await stop();
  assert.deepEqual((await agent.handle({op:'status'})).recovery,first);
  assert.equal((await agent.handle({op:'resume',incident:first.id,packet:signed})).ok,false);
  const attempts = await Promise.all([resume(first.id),resume(first.id)]);
  assert.deepEqual(attempts[0],live);
  assert.equal(attempts[1].ok,false);
  const second = await stop();
  assert.notEqual(first.id,second.id);
  assert.equal((await resume(first.id)).ok,false);
  await agent.handle({op:'release', packet:packet('v2',quoteModule(CLAMPED))});
  assert.equal((await resume(second.id)).ok,false);
  const third = await stop();
  agent.packets.set(agent.healthy,{...signed,signature:'invalid'});
  assert.equal((await resume(third.id)).ok,false);
  assert.equal((await agent.handle({op:'status'})).active,null);
});

test('field recovery is off by default even for a stopped quote worker', async t => {
  const agent = new FieldAgent(publicKey);
  t.after(()=>agent.close());
  await agent.handle({op:'release',packet:packet('sample',quoteModule(CLAMPED))});
  const exit = new Promise(resolve=>agent.child.once('exit',resolve));
  agent.child.kill();
  await exit;
  assert.equal((await agent.handle({op:'status'})).recovery,undefined);
  assert.equal((await agent.handle({op:'resume',incident:'missing'})).ok,false);
});

test('autonomous field recovery needs no polls, blocks invalid packets and never loops', async t => {
  const agent = new FieldAgent(publicKey,{autoRecover:true});
  t.after(()=>agent.close());
  const signed = packet('v1',quoteModule(CLAMPED));
  await agent.handle({op:'release',packet:signed});
  agent.packets.set(agent.healthy,{...signed,signature:'invalid'});
  const stopped = new Promise(done=>agent.child.once('exit',done));
  agent.child.kill();
  await stopped;
  await agent.queue;
  const fault = await agent.handle({op:'status'});
  assert.equal(fault.policy.phase,'pending');
  assert.equal(fault.recovery,undefined);
  assert.equal((await agent.handle({op:'resume',incident:agent.incident.id})).ok,false);
  await new Promise(resolve=>setTimeout(resolve,3300));
  const state = await agent.handle({op:'status'});
  assert.equal(state.policy.phase,'failed');
  assert.equal(state.policy.attempts,1);
  assert.equal(state.policy.successes,0);
  assert.equal(state.active,null);
  assert.equal(agent.nextAttempt,Infinity);
  assert.equal((await agent.handle({op:'release',packet:signed})).ok,true);
  assert.equal(agent.nextAttempt,0);
});

test('manual intervention, replacement or shutdown cancels the scheduled restart', async t => {
  const agent = new FieldAgent(publicKey,{autoRecover:true,allowRecovery:true,drill:true});
  t.after(()=>agent.close());
  const release = revision=>agent.handle({op:'release',packet:packet(revision,quoteModule(CLAMPED))});
  const stop = async () => {
    const exited = new Promise(resolve=>agent.child.once('exit',resolve));
    assert.equal(agent.stopForDrill(),true);
    await exited;
    const state = await agent.handle({op:'status'});
    assert.equal(state.policy.phase,'pending');
    return state.recovery.id;
  };
  await release('v1');
  const id = await stop();
  assert.equal((await agent.handle({op:'resume',incident:id})).ok,true);
  const stale = await stop();
  await release('v2');
  assert.equal((await agent.handle({op:'resume',incident:stale})).ok,false);
  const live = agent.child;
  await new Promise(resolve=>setTimeout(resolve,3200));
  assert.equal(agent.child,live);
  assert.equal((await agent.handle({op:'status'})).policy.attempts,0);
  await stop();
  await agent.close();
  assert.equal(agent.child,null);
});
