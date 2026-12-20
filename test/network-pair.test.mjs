import { adminHeaders } from '../tools/session-fixture.mjs'
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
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
import { observe, pairedSource, serve } from '../developer/dashboard.mjs';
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
  assert.equal((await source.exchange({op:'drillReady'})).ready,false);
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

for (const automatic of [false,true]) test(
  'packaged field process and paired drill over mTLS with ' + (automatic ? 'autonomous recovery' : 'operator recovery'),
  { skip, timeout: 50000 }, async t => {
    const host = Object.values(networkInterfaces()).flat().find(i => i?.internal && i.family === 'IPv4').address;
    const sock = reservePort();
    sock.listen(0, host);
    await once(sock, 'listening');
    const port = sock.address().port;
    await new Promise(done => sock.close(done));
    // Windows keeps the field working directory open until the child exits.
    // Register cleanup before pairedFixture registers directory removal.
    let app, child, closed;
    t.after(async () => {
      if (app) await app.close();
      child?.kill();
      await closed;
    });
    const { path } = pairedFixture(t, host, port);
    const env = process.env.SystemRoot ? { SystemRoot:process.env.SystemRoot } : {};
    child = spawn(process.execPath, ['--env-file=field.env','app/field/main.mjs','--lan','--drill', ...(automatic ? ['--auto-recover'] : [])],
      { cwd:join(path, 'field'), env, windowsHide:true, stdio:['pipe','ignore','pipe'] });
    closed = once(child, 'close');
    let output = '';
    child.stderr.on('data', chunk => { output += chunk; });
    const waitFor = async check => {
      for (let i=0; i<100; i++) {
        if (await check()) return;
        await new Promise(resolve => setTimeout(resolve, 80));
      }
      assert.fail('Timed out waiting for the paired test process');
    };
    await waitFor(() => output.includes('Kiosk listener ready.'));
    const source = await pairedSource(path, !automatic);
    const entry = fileURLToPath(new URL('../developer/trial.mjs', import.meta.url));
    const run = spawnSync(process.execPath, [entry, '--pair', path, '--drill'], {
      encoding:'utf8', timeout:25000, windowsHide:true, env:{...process.env,SHARES_CODEX_BIN:'must-not-run'}
    });
    assert.equal(run.status,0,run.stderr);
    const report = JSON.parse(run.stdout);
    assert.equal(report.mode,'paired-test-device');
    assert.equal(report.sourceOrigin,'bundled-wat');
    assert.equal(report.rejected.actual,1750);
    assert.equal(report.verified.corrected.actual,1250);
    app = await serve([source]);
    const headers = await adminHeaders(app);
    const read = async () => (await (await fetch(app.url+'/state',{headers})).json())[0];
    await waitFor(async () => (await read()).state === 'online');
    const before = await read();
    assert.equal((await source.exchange({op:'drillReady'})).ready,false);
    assert.equal(before.digest,report.verified.digest);
    assert.equal((await fetch(app.url+'/drill',{method:'POST',headers:{...headers,origin:app.url}})).status,404);
    child.stdin.write('drill\n');
    await waitFor(async () => (await read()).state === 'unavailable');
    const incident = await read();
    assert.equal(incident.active,undefined);
    if (automatic) {
      assert.equal(incident.recovery, undefined);
      assert.equal(incident.policy.phase, 'pending');
      assert.equal(incident.policy.reason, 'drill');
      await waitFor(async () => (await read()).policy?.phase === 'verified');
      const restored = await read();
      assert.equal(restored.policy.attempts, 1);
      assert.equal(restored.policy.successes, 1);
      assert.equal(restored.digest,before.digest);
      assert.equal(restored.price,'12.50');
      child.stdin.write('drill\n');
      await waitFor(async () => (await read()).policy?.phase === 'held');
      assert.equal((await read()).policy.attempts, 1);
      return;
    }
    assert.equal(incident.recovery.digest,before.digest);
    const resume = (id, device=source.id) => fetch(app.url+'/resume',{method:'POST',headers:{
      ...headers,origin:app.url,'X-Device':device,'X-Incident':id
    }});
    assert.equal((await resume(randomUUID())).status,409);
    assert.equal((await resume(incident.recovery.id,'wrong-device')).status,409);
    assert.equal((await resume(incident.recovery.id)).status,204);
    assert.equal((await resume(incident.recovery.id)).status,409);
    const after = await read();
    assert.equal(after.state,'online');
    assert.equal(after.active,before.active);
    assert.equal(after.digest,before.digest);
    assert.equal(after.price,'12.50');
    assert.equal(after.last.kind,'stopped');
    const checks = await source.exchange({op:'test'});
    assert.equal(checks.ok,true);
    assert.ok(checks.checks.every(c => c.actual === c.expected));
  });

test('one dashboard tracks two independent packaged agents over mTLS and targets only the authorized one',
  { skip, timeout: 45000 }, async t => {
    const host = '127.0.0.1';
    const children = [], sources = [];
    let app;
    t.after(async () => {
      await app?.close();
      for (const { child, closed } of children) {
        child.kill();
        await closed;
      }
    });
    for (const site of ['North','South']) {
      const socket = reservePort();
      socket.listen(0,host);
      await once(socket,'listening');
      const port = socket.address().port;
      await new Promise(done=>socket.close(done));
      const {path,developer} = pairedFixture(t,host,port);
      const child = spawn(process.execPath,['--env-file=field.env','app/field/main.mjs','--lan','--drill'],{
        cwd:join(path,'field'),env:process.env.SystemRoot ? {SystemRoot:process.env.SystemRoot} : {},
        windowsHide:true,stdio:['pipe','ignore','pipe']
      });
      children.push({child,closed:once(child,'close')});
      const [msg] = await once(child.stderr,'data',{signal:AbortSignal.timeout(5000)});
      assert.match(String(msg),/Kiosk listener ready/);
      const source = {...await pairedSource(path,site==='North'),site};
      sources.push(source);
      const agent = new DeveloperAgent(source.exchange,createPrivateKey(readFileSync(developer.SHARES_RELEASE_SIGN_FILE)));
      const file = new URL('../examples/kiosk.baseline.wat',import.meta.url);
      const {template} = await compileWat(readFileSync(file,'utf8'));
      assert.equal((await agent.release(site,template)).ok,true);
    }
    app = await serve(sources);
    const headers = await adminHeaders(app);
    async function until(...states) {
      for (let i=0;i<100;i++) {
        const rows = await (await fetch(app.url+'/fleet',{headers})).json();
        if (rows.every((d,i)=>d.state===states[i])) return rows;
        await new Promise(done=>setTimeout(done,80));
      }
      assert.fail('Fleet status did not converge');
    }
    const ready = await until('online','online');
    assert.deepEqual(ready.map(d=>d.site),['North','South']);
    for (const {child} of children) child.stdin.write('drill\n');
    const [a,b] = await until('unavailable','unavailable');
    assert.equal(b.recovery,undefined);
    const resume = id=>fetch(app.url+'/resume',{method:'POST',headers:{
      ...headers,origin:app.url,'X-Device':id,'X-Incident':a.recovery.id
    }});
    assert.equal((await resume(b.id)).status,409);
    assert.equal((await resume(a.id)).status,204);
    const [left,right] = await until('online','unavailable');
    assert.equal(left.price,'12.50');
    assert.equal(left.active,'North');
    assert.equal(left.events[0].change,'cleared');
    assert.equal(right.events[0].change,'opened');
    assert.doesNotMatch(JSON.stringify([left,right]),/SHARES_|127\.0\.0\.1|developer\.env/);
  });
