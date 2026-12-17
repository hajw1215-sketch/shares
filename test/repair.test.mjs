// Exercise the developer flow with a real field agent and an injected source proposal.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DeveloperAgent } from '../developer/agent.mjs';
import { codexChildEnv, readCodexAnswer } from '../developer/codex-repair.mjs';
import { normalizeFingerprint, RepairSession } from '../developer/repair.mjs';
import { compileWat } from '../developer/wat.mjs';
import { FieldAgent } from '../field/agent.mjs';

const fingerprint = '12'.repeat(32);
const baseline = await readFile(new URL('../examples/kiosk.baseline.wat', import.meta.url), 'utf8');
const broken = await readFile(new URL('../examples/kiosk.broken.wat', import.meta.url), 'utf8');
const fixed = '(module (func (export "quote") (param i32 i32 i32) (result i32)'
  + ' (local i32) (local.set 3 (i32.mul (local.get 0) (local.get 1)))'
  + ' (select (i32.const 0) (i32.sub (local.get 3) (local.get 2))'
  + ' (i32.lt_s (local.get 3) (local.get 2)))))';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

async function fixture(t, exchange) {
  const field = new FieldAgent(publicKey);
  const requests = [];
  const agent = new DeveloperAgent(request => {
    requests.push(request);
    return exchange ? exchange(field, request) : field.handle(request);
  }, privateKey);
  const directory = await mkdtemp(join(tmpdir(), 'shares-test-repair-'));
  t.after(() => field.close());
  t.after(() => rm(directory, { recursive: true, force: true }));
  return {
    session: new RepairSession(agent, fingerprint),
    receipt: join(directory, 'diagnosis.json'),
    source: join(directory, 'fixed.wat'),
    field,
    requests,
  };
}

test('one proposal uses only the matching journal failure and is verified on the device', async (t) => {
  const { session, receipt, source, field, requests } = await fixture(t);
  const seeded = await session.seed('baseline', baseline);
  field.log('unrelated', 'synthetic journal sentinel');
  const diagnosed = await session.diagnose('broken', broken, receipt);
  assert.equal(diagnosed.recovered.status.active, 'baseline');
  assert.equal(diagnosed.recovered.status.digest, seeded.releaseDigest);
  assert.equal(diagnosed.diagnosis.expected, 1250);
  assert.equal(diagnosed.diagnosis.actual, 1750);
  let calls = 0;
  const repaired = await session.auto(receipt, 'fixed', source, async prompt => {
    calls++;
    const data = JSON.parse(prompt.split('\n').at(-1));
    assert.deepEqual(data, {
      failedRevision: 'broken',
      onDeviceFailure: { qty: 2, unitCents: 750, discountCents: 250, expected: 1250, actual: 1750 },
      source: broken,
    });
    assert.ok(!prompt.includes('synthetic journal sentinel'));
    assert.ok(!prompt.includes(fingerprint));
    assert.ok(!prompt.includes(seeded.releaseDigest));
    return fixed;
  });
  assert.equal(calls, 1);
  assert.equal(await readFile(source, 'utf8'), fixed);
  assert.notEqual(repaired.releaseDigest, diagnosed.failedDigest);
  assert.notEqual(repaired.releaseDigest, seeded.releaseDigest);
  assert.equal(repaired.status.rendered, 'Total 12.50');
  assert.equal(repaired.status.digest, repaired.releaseDigest);
  assert.equal(repaired.test.active, 'fixed');
  assert.ok(repaired.test.checks.every(check => check.expected === check.actual));
  assert.deepEqual(requests.filter(item => item.op === 'release').map(item => item.packet.revision),
    ['baseline', 'broken', 'fixed']);
  assert.deepEqual(requests.filter(item => item.op === 'release').at(-1).expectedActive,
    { revision: 'baseline', digest: seeded.releaseDigest });
  assert.deepEqual(requests.filter(item => item.op === 'release').at(-1).expectedFailure,
    { revision: 'broken', digest: diagnosed.failedDigest });
  assert.deepEqual(requests.slice(-3).map(item => item.op), ['status', 'test', 'status']);
});

test('recover reconciles one unacknowledged candidate without resending', async (t) => {
  const { session, receipt, requests } = await fixture(t, async (field, request) => {
    const reply = await field.handle(request);
    if (request.packet?.revision === 'broken') throw new Error('lost response');
    return reply;
  });
  await session.seed('baseline', baseline);
  await assert.rejects(session.diagnose('broken', broken, receipt), /unknown.*recover/i);
  assert.equal(JSON.parse(await readFile(receipt, 'utf8')).diagnosis, null);
  assert.equal((await session.recover(receipt)).diagnosis.actual, 1750);
  assert.equal(JSON.parse(await readFile(receipt, 'utf8')).diagnosis.actual, 1750);
  assert.equal(requests.filter(item => item.packet?.revision === 'broken').length, 1);
});

test('a stale or wrong-device receipt stops repair before a proposal or release', async (t) => {
  const { session, receipt, source, field, requests } = await fixture(t);
  await session.seed('baseline', baseline);
  await session.diagnose('broken', broken, receipt);
  const wrongClient = new RepairSession(session.agent, 'ab'.repeat(32));
  await assert.rejects(wrongClient.apply(receipt, 'fixed', fixed), /different paired device/);
  const racer = new DeveloperAgent(request => field.handle(request), privateKey);
  await racer.release('another', (await compileWat(baseline)).template);
  await assert.rejects(session.auto(receipt, 'fixed', source, () => assert.fail('stale receipt invoiced')),
    /live revision or digest/);
  assert.ok(!requests.some(item => item.packet?.revision === 'fixed'));
});

test('a concurrent live change between verification and deployment triggers the release precondition', async (t) => {
  const { session, receipt, field } = await fixture(t, async (field, request) => {
    if (request.packet?.revision === 'fixed') {
      const rival = new DeveloperAgent(command => field.handle(command), privateKey);
      await rival.release('rival', (await compileWat(baseline)).template);
    }
    return field.handle(request);
  });
  await session.seed('baseline', baseline);
  await session.diagnose('broken', broken, receipt);
  await assert.rejects(session.apply(receipt, 'fixed', fixed), /did not accept/);
  assert.equal((await field.handle({ op: 'status' })).active, 'rival');
  assert.ok(!(await field.handle({ op: 'logs' })).entries.some(entry => entry.revision === 'fixed'));
});

test('a new failure makes the earlier repair receipt stale before inference or at deployment', async (t) => {
  const compiled = await compileWat(broken);
  const { session, receipt, source, field, requests } = await fixture(t, async (field, request) => {
    if (request.packet?.revision === 'fixed') {
      const rival = new DeveloperAgent(command => field.handle(command), privateKey);
      await rival.release('newer-failure', compiled.template);
    }
    return field.handle(request);
  });
  await session.seed('baseline', baseline);
  await session.diagnose('broken', broken, receipt);
  await assert.rejects(session.apply(receipt, 'fixed', fixed), /did not accept/);
  assert.equal((await field.handle({ op: 'status' })).active, 'baseline');
  await assert.rejects(session.auto(receipt, 'different-fix', source, () => assert.fail('stale receipt invoiced')),
    /latest device pricing failure/);
  assert.ok(!requests.some(item => item.packet?.revision === 'different-fix'));
});

test('a failing proposal keeps the baseline and a failed final response is verified separately', async (t) => {
  const { session, receipt, source, requests } = await fixture(t, async (field, request) => {
    const reply = await field.handle(request);
    if (request.packet?.revision === 'fixed') throw new Error('lost response');
    return reply;
  });
  await session.seed('baseline', baseline);
  await session.diagnose('broken', broken, receipt);
  await assert.rejects(session.auto(receipt, 'fixed', source, async () => {
    throw new Error('model unavailable');
  }), /model unavailable/);
  await assert.rejects(readFile(source), { code: 'ENOENT' });
  await assert.rejects(session.apply(receipt, 'fixed', broken), /matches the failed release/);
  assert.ok(!requests.some(item => item.packet?.revision === 'fixed'));
  await assert.rejects(session.auto(receipt, 'fixed', source, async () => fixed), /unknown.*verify/i);
  const checked = await session.verify({ revision: 'fixed', ...await compileWat(await readFile(source, 'utf8')) });
  assert.equal(checked.test.active, 'fixed');
  assert.equal(requests.filter(item => item.packet?.revision === 'fixed').length, 1);
});

test('Codex answer handling rejects tool events and strips credential variables from child environment', () => {
  const allowed = { Path: 'bin', USERPROFILE: 'user', CODEX_HOME: 'codex' };
  assert.deepEqual(codexChildEnv({ ...allowed, OPENAI_API_KEY: 'secret', SHARES_KEY_FILE: 'tls.key',
    SHARES_RELEASE_SIGN_FILE: 'sign.key', SHARES_PEER: 'device' }), allowed);
  const events = [
    { type: 'thread.started' },
    { type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify({ source: fixed }) } },
    { type: 'turn.completed' },
  ];
  const serialize = events => events.map(item => JSON.stringify(item)).join('\n');
  assert.equal(readCodexAnswer(serialize(events)), fixed);
  assert.throws(() => readCodexAnswer(serialize(events.slice(0, -1))), /completed answer/);
  assert.throws(() => readCodexAnswer(serialize([
    { type: 'item.completed', item: { type: 'command_execution' } }, ...events,
  ])), /unexpected tool/);
  assert.equal(normalizeFingerprint('AB:'.repeat(31) + 'AB'), 'ab'.repeat(32));
  assert.throws(() => normalizeFingerprint(''), /SHARES_DEVICE_FINGERPRINT/);
});
