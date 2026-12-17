// Drive a kiosk release, inspect its real error journal and send a corrected release.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { DeveloperAgent } from './agent.mjs';
import { encodeMessage, readMessages } from '../shared/protocol.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const entry = fileURLToPath(new URL('../field/main.mjs', import.meta.url));
const field = spawn(process.execPath, [entry, '--stdio'], {
  env: {
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    SHARES_DEMO_VERIFY: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  },
  stdio: ['pipe', 'pipe', 'inherit'],
});
const exited = once(field, 'close');
const replies = readMessages(field.stdout);
const developer = new DeveloperAgent(async request => {
  field.stdin.write(encodeMessage(request));
  const reply = await replies.next();
  if (reply.done) throw new Error('Field agent closed before responding.');
  return reply.value;
}, privateKey);

try {
  const first = await developer.release('v1', 'Total {{total}}');
  assert.equal(first.rendered, 'Total 12.50');
  console.log(`v1 live: ${first.rendered}`);

  const brokenTemplate = 'Amount due: {{subtotal}}';
  const failed = await developer.release('v2', brokenTemplate);
  assert.equal(failed.ok, false);
  const restored = await developer.status();
  assert.deepEqual(restored, first);
  console.log(`v2 failed; restored ${restored.active}: ${restored.rendered}`);

  const journal = await developer.logs();
  const entry = journal.entries.find(event => event.revision === 'v2');
  assert.match(entry?.message ?? '', /Unknown field: subtotal/u);
  console.log(`device log [${entry.revision}]: ${entry.message}`);

  const corrected = brokenTemplate.replace('{{subtotal}}', '{{total}}');
  const fixed = await developer.release('v3', corrected);
  assert.equal(fixed.ok, true);
  assert.equal(fixed.active, 'v3');
  assert.equal(fixed.rendered, 'Amount due: 12.50');
  console.log(`v3 live: ${fixed.rendered}`);
} finally {
  field.stdin.end();
  const [exitCode] = await exited;
  if (exitCode !== 0) throw new Error('Field agent did not exit cleanly.');
}
