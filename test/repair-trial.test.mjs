// Check the one-command trial's opt-in and proof requirements without calling a model.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { summarizeTrial } from '../developer/trial.mjs';

test('the trial refuses to run without explicit AI opt-in and one target mode', () => {
  const entry = fileURLToPath(new URL('../developer/trial.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' });
  const blocked = run('--local');
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /Add --ai/);
  assert.equal(run('--help').status, 0);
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
  const summary = summarizeTrial(trial);
  assert.equal(summary.baseline.checksPassed, 2);
  assert.equal(summary.verified.checksPassed, 2);
  assert.deepEqual(summary.verified.corrected, check);
  assert.throws(() => summarizeTrial({ ...trial, compiled: { ...trial.compiled, digest: 'different' } }), /match/);
  const noReplay = { checks: test.checks.slice(1) };
  assert.throws(() => summarizeTrial({ ...trial, fixed: { ...trial.fixed, test: noReplay } }), /exact failing input/);
  assert.throws(() => summarizeTrial({ ...trial, verified: { ...trial.verified, test: noReplay } }), /exact failing input/);
});
