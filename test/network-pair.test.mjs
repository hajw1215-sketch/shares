import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, randomUUID, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import test from 'node:test';
import { createServer as reservePort } from 'node:net';
import { callDevice, listenForDevice } from '../shared/network.mjs';
import { observe, pairedSource } from '../developer/dashboard.mjs';
import { FieldAgent } from '../field/agent.mjs';
import { DeveloperAgent } from '../developer/agent.mjs';
import { compileWat } from '../developer/wat.mjs';
import { encodeMessage } from '../shared/protocol.mjs';

const pairingTool = fileURLToPath(new URL('../tools/pair.py', import.meta.url));
const python = process.env.SHARES_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const available = spawnSync(python, ['-c', 'import cryptography'], { stdio: 'ignore' }).status === 0;

function pairedFixture(t, address, port) {
  const path = join(homedir(), `shares-pair-test-${randomUUID()}`);
  const args = [pairingTool, '--address', address, '--out', path];
  if (port) args.push('--port', String(port));
  const output = spawnSync(python, args, { encoding: 'utf8' });
  assert.equal(output.status, 0, output.stderr);
  t.after(() => rmSync(path, { recursive: true }));
  const read = role => {
    const side = join(path, role);
    const env = parseEnv(readFileSync(join(side, `${role}.env`), 'utf8'));
    for (const setting of Object.keys(env)) {
      if (setting.endsWith('_FILE')) env[setting] = join(side, env[setting]);
    }
    return env;
  };
  return { path, args, developer: read('developer'), field: read('field') };
}

async function listen(t, env, host) {
  let messages = 0;
  const listener = createServer({
    key: readFileSync(env.SHARES_KEY_FILE),
    cert: readFileSync(env.SHARES_CERT_FILE),
    ca: readFileSync(env.SHARES_CA_FILE),
    minVersion: 'TLSv1.3',
    requestCert: true,
    rejectUnauthorized: true,
  }, socket => {
    socket.on('error', () => socket.destroy());
    socket.once('data', () => {
      messages += 1;
      socket.end(encodeMessage({ ok: true }));
    });
  });
  listener.listen(0, host);
  await once(listener, 'listening');
  t.after(() => new Promise(resolve => listener.close(resolve)));
  return { port: String(listener.address().port), messages: () => messages };
}

const skip = available ? false : 'The pairing fixture requires Python and cryptography.';

test('the dashboard follows a real paired agent over pinned mutual TLS', { skip }, async t => {
  const host = Object.values(networkInterfaces()).flat().find(i => i?.internal && i.family === 'IPv4').address;
  const sock = reservePort();
  sock.listen(0, host);
  await once(sock, 'listening');
  const port = sock.address().port;
  await new Promise(done => sock.close(done));
  const { path, developer, field } = pairedFixture(t, host, port);
  const kiosk = new FieldAgent(createPublicKey(readFileSync(field.SHARES_RELEASE_VERIFY_FILE)));
  const listener = listenForDevice('--lan', kiosk, field);
  t.after(async () => {
    await new Promise(done => listener.close(done));
    await kiosk.close();
  });
  await once(listener, 'listening');
  const source = await pairedSource(path);
  assert.equal((await observe(source.exchange)).state, 'idle');
  const writer = new DeveloperAgent(r => callDevice(r, developer),
    createPrivateKey(readFileSync(developer.SHARES_RELEASE_SIGN_FILE)));
  for (const name of ['baseline', 'broken', 'repaired']) {
    const file = new URL('../examples/kiosk.' + name + '.wat', import.meta.url);
    const { template } = await compileWat(readFileSync(file, 'utf8'));
    await writer.release(name, template);
    const snapshot = await observe(source.exchange);
    assert.equal(snapshot.active, name === 'broken' ? 'baseline' : name);
    assert.equal(snapshot.price, '12.50');
    assert.equal(snapshot.failures, name === 'baseline' ? 0 : 1);
  }
});

test('pairing output is separated, pinned and protected against overwrite', { skip }, t => {
  const host = Object.values(networkInterfaces()).flat().find(
    item => item?.internal && item.family === 'IPv4'
  ).address;
  const { path, args, developer, field } = pairedFixture(t, host);
  assert.deepEqual(readdirSync(path).sort(), ['developer', 'field']);
  assert.deepEqual(readdirSync(join(path, 'field')).sort(),
    ['app', 'ca.pem', 'field.env', 'release-verify.pem', 'start-field.cmd', 'tls-cert.pem', 'tls-key.pem']);
  assert.deepEqual(readdirSync(join(path, 'field', 'app')).sort(), ['field', 'shared']);
  assert.deepEqual(readdirSync(join(path, 'developer')).sort(),
    ['ca.pem', 'developer.env', 'release-sign.pem', 'tls-cert.pem', 'tls-key.pem']);
  const server = new X509Certificate(readFileSync(field.SHARES_CERT_FILE));
  const client = new X509Certificate(readFileSync(developer.SHARES_CERT_FILE));
  const ca = new X509Certificate(readFileSync(developer.SHARES_CA_FILE));
  assert.equal(server.checkIP(host), host);
  assert.equal(server.fingerprint256.replaceAll(':', '').toLowerCase(),
    developer.SHARES_DEVICE_FINGERPRINT);
  assert.notEqual(server.fingerprint256, client.fingerprint256);
  assert.ok(server.verify(ca.publicKey));
  assert.ok(client.verify(ca.publicKey));
  const privateKey = createPrivateKey(readFileSync(developer.SHARES_RELEASE_SIGN_FILE));
  const publicKey = createPublicKey(readFileSync(field.SHARES_RELEASE_VERIFY_FILE));
  assert.equal(privateKey.asymmetricKeyType, 'rsa');
  assert.ok(createPublicKey(privateKey).equals(publicKey));
  const launch = spawnSync(process.execPath, ['--env-file=field.env', 'app/field/main.mjs'], {
    cwd: join(path, 'field'),
    env: {
      ...process.env,
      SHARES_DEMO_VERIFY: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    },
    input: '',
    encoding: 'utf8',
  });
  assert.equal(launch.status, 0, launch.stderr);
  if (process.platform !== 'win32') {
    assert.equal(statSync(path).mode & 0o077, 0);
    assert.equal(statSync(developer.SHARES_RELEASE_SIGN_FILE).mode & 0o077, 0);
  }
  const repeated = spawnSync(python, args, { encoding: 'utf8' });
  assert.notEqual(repeated.status, 0);
  assert.match(repeated.stderr, /already exists/u);
  assert.ok(privateKey.equals(createPrivateKey(readFileSync(developer.SHARES_RELEASE_SIGN_FILE))));
});

test('the client sends data only after CA, address and optional pin checks', { skip }, async t => {
  const host = Object.values(networkInterfaces()).flat().find(
    item => item?.internal && item.family === 'IPv4'
  ).address;
  const { developer, field } = pairedFixture(t, host);
  const listener = await listen(t, field, host);
  const env = { ...developer, SHARES_PORT: listener.port };

  await assert.rejects(callDevice({ status: true }, {
    ...env, SHARES_DEVICE_FINGERPRINT: '0'.repeat(64),
  }), /fingerprint does not match/u);
  await assert.rejects(callDevice({ status: true }, {
    ...env, SHARES_DEVICE_FINGERPRINT: 'invalid',
  }), /Expected a lowercase SHA-256/u);
  await assert.rejects(callDevice({ status: true }, {
    ...env, SHARES_CA_FILE: developer.SHARES_CERT_FILE,
  }), error => ['SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'].includes(error.code));
  assert.equal(listener.messages(), 0);

  const mismatch = host.split('.').map(Number);
  mismatch[3] ^= 3;
  const other = pairedFixture(t, mismatch.join('.'));
  const wrongAddress = await listen(t, other.field, host);
  await assert.rejects(callDevice({ status: true }, {
    ...other.developer, SHARES_PEER: host, SHARES_PORT: wrongAddress.port,
  }), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
  assert.equal(wrongAddress.messages(), 0);

  assert.deepEqual(await callDevice({ status: true }, env), { ok: true });
  delete env.SHARES_DEVICE_FINGERPRINT;
  assert.deepEqual(await callDevice({ status: true }, env), { ok: true });
  assert.equal(listener.messages(), 2);
});
