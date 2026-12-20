// Check the one-command trial's opt-in and proof requirements without calling a model.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { summarizeTrial } from '../developer/trial.mjs';

test('the trial requires explicit paired drill opt-in and rejects mixed target modes', () => {
  const entry = fileURLToPath(new URL('../developer/trial.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' });
  const blocked = run('--local');
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /Add --ai/);
  assert.equal(run('--help').status, 0);
  for (const args of [['--local', '--sample', '--ai'], ['--sample', '--pair', 'other'],
    ['--drill'], ['--local', '--drill'], ['--pair', 'other', '--drill', '--ai'],
    ['--pair', 'other', '--drill', '--sample'], ['--sample'], ['--sample', '--sample'], ['--local', '--local', '--sample']]) {
    assert.equal(run(...args).status, 1);
  }
  assert.equal(run('--ai', '--local', '--pair', 'other').status, 1);
});

test('the trial requires the exact failed input on both reads and matches the local source to the live digest', () => {
  const check = { qty: 3, unitCents: 150, discountCents: 77, expected: 373, actual: 373 };
  const test = { checks: [check, { ...check, qty: 4 }] };
  const sourceSha256 = 'source-proof';
  const trial = {
    local: true,
    seed: { revision: 'baseline', releaseDigest: 'baseline-digest', test },
    diagnosed: { failed: 'broken', failedDigest: 'broken-digest', diagnosis: { ...check, actual: 500 },
      recovered: { status: { active: 'baseline', digest: 'baseline-digest' } } },
    fixed: { revision: 'fixed', releaseDigest: 'fixed-digest', sourceSha256, sourceOrigin: 'codex-cli', test },
    verified: { status: { active: 'fixed', digest: 'fixed-digest', rendered: 'Total 12.50' }, test },
    compiled: { digest: 'fixed-digest', sourceSha256 },
  };
  const bundled = { ...trial, sample: true, fixed: { ...trial.fixed, sourceOrigin: 'bundled-wat' } };
  assert.equal(summarizeTrial(bundled).sourceOrigin, 'bundled-wat');
  assert.throws(() => summarizeTrial({ ...bundled, local: false }), /match/);
  assert.throws(() => summarizeTrial({ ...bundled, drill:true }), /match/);
  assert.equal(summarizeTrial({ ...bundled, local:false, drill:true }).mode,'paired-test-device');
  assert.throws(() => summarizeTrial({ ...bundled, sample: false }), /match/);
  assert.throws(() => summarizeTrial({ ...trial, sample: true }), /match/);
  const stale = { ...bundled, seed: { ...trial.seed, releaseDigest: 'fixed-digest' },
    diagnosed: { ...trial.diagnosed, recovered: { status: { active: 'baseline', digest: 'fixed-digest' } } } };
  assert.throws(() => summarizeTrial(stale), /match/);
  const summary = summarizeTrial(trial);
  assert.equal(summary.baseline.checksPassed, 2);
  assert.equal(summary.verified.checksPassed, 2);
  assert.deepEqual(summary.verified.corrected, check);
  assert.throws(() => summarizeTrial({ ...trial, compiled: { ...trial.compiled, digest: 'different' } }), /match/);
  const noReplay = { checks: test.checks.slice(1) };
  assert.throws(() => summarizeTrial({ ...trial, fixed: { ...trial.fixed, test: noReplay } }), /exact failing input/);
  assert.throws(() => summarizeTrial({ ...trial, verified: { ...trial.verified, test: noReplay } }), /exact failing input/);
});

test('local replay signs and verifies the same three payloads as the browser without a model', t => {
  const python = process.env.SHARES_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  if (spawnSync(python, ['-c', 'import cryptography']).status !== 0) return t.skip('Python cryptography required');
  const entry = fileURLToPath(new URL('../developer/trial.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [entry, '--local', '--sample'], {
    env: { ...process.env, SHARES_CODEX_BIN: 'must-not-run' }, encoding: 'utf8', timeout: 90000,
  });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  const js = readFileSync(new URL('../docs/modules.js', import.meta.url), 'utf8');
  const samples = JSON.parse(js.slice(js.indexOf('{')));
  assert.equal(result.mode, 'loopback');
  assert.equal(result.sourceOrigin, 'bundled-wat');
  assert.equal(result.artifacts, undefined);
  assert.equal(result.baseline.digest, samples.baseline.digest);
  assert.equal(result.rejected.digest, samples.broken.digest);
  assert.equal(result.rejected.restored, result.baseline.revision);
  assert.equal(result.rejected.actual, 1750);
  assert.equal(result.verified.digest, samples.repaired.digest);
  assert.notEqual(result.verified.active, result.baseline.revision);
  assert.equal(result.verified.corrected.actual, 1250);
  assert.equal(result.verified.corrected.expected, 1250);
  for (const key of ['qty', 'unitCents', 'discountCents']) {
    assert.equal(result.verified.corrected[key], result.rejected[key]);
  }
});
