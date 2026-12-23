import { startCenter } from '../developer/center.mjs'
import { invite,stage } from '../developer/registry.mjs'
import { request as tlsRequest } from 'node:https'
import { setTimeout as delay } from 'node:timers/promises'
import { adminHeaders } from '../tools/session-fixture.mjs'
import assert from 'node:assert/strict';
import { promisify } from 'node:util'
import { execFile, spawn, spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, randomUUID, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { writeFileSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import test from 'node:test';
import { createServer as reservePort } from 'node:net';
import { callDevice, listenForDevice, privateAddress } from '../shared/network.mjs';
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
  assert.deepEqual(readdirSync(join(path, 'field', 'app')).sort(), ['docs', 'field', 'shared']);
  assert.deepEqual(readdirSync(join(path, 'field', 'app', 'docs')), ['quality.js']);
  assert.match(readFileSync(join(path, 'field', 'app', 'docs', 'quality.js'), 'utf8'), /function tuneVideo/);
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
    if (!automatic) writeFileSync(join(path,'field','shares-programs.json'),JSON.stringify({programs:['node.exe']}))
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
    if (!automatic) {
      await waitFor(async () => (await read()).programs?.[0]?.checkedAt>0)
      const [observed]=(await read()).programs
      assert.equal(observed.name,'node.exe')
      assert.equal(observed.restart,'off')
      assert.ok(observed.stats.up+observed.stats.down+observed.stats.unknown>0)
      assert.equal(observed.path,undefined)
      if (process.platform==='win32') assert.ok(observed.count>0)
      else assert.equal(observed.count,null)
    }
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

test('center enrolls a live pinned pair once, enforces roles and verifies signed deployment across restarts',{skip},async t=>{
  const address = '127.0.0.1'
  const reserve = reservePort()
  reserve.listen(0,address)
  await once(reserve,'listening')
  const port = reserve.address().port
  const {path,field,developer} = pairedFixture(t,address,port)
  await new Promise(done=>reserve.close(done))
  const kiosk = new FieldAgent(createPublicKey(readFileSync(field.SHARES_RELEASE_VERIFY_FILE)))
  const dir = join(path,'center')
  const tls = {SHARES_CENTER_CERT:field.SHARES_CERT_FILE,SHARES_CENTER_KEY:field.SHARES_KEY_FILE}
  await assert.rejects(startCenter(dir,tls,['--https',address],0),/locally/)
  await assert.rejects(startCenter(dir,tls,['--https','10.0.0.5'],0),/mismatch/)
  const listener = listenForDevice('--lan',kiosk,field)
  await once(listener,'listening')
  let app
  t.after(async()=>{
    await app?.close()
    await new Promise(done=>listener.close(done))
    await kiosk.close()
  })
  app = await startCenter(dir,{},[],0)
  const credentials = {name:'manager',password:randomUUID()}
  const post = (route,data,token)=>fetch(app.url+route,{method:'POST',headers:{
    'X-ShareS':'dashboard',origin:app.url,'Content-Type':'application/json',Authorization:'Bearer '+token
  },body:JSON.stringify(data)})
  async function login(data) {
    const reply = await post('/login',data)
    assert.equal(reply.status,200)
    return (await reply.json()).token
  }
  const get = async token=>{
    const rows = await (await fetch(app.url+'/fleet',{headers:{'X-ShareS':'dashboard',Authorization:'Bearer '+token}})).json()
    assert.ok(!JSON.stringify(rows).includes('pem'))
    return rows
  }
  const admin = await login({...credentials,code:app.setup})
  assert.deepEqual(await get(admin),[])
  const limited = {name:'tech',password:randomUUID()}
  assert.equal((await post('/users',{...limited,action:'create',role:'operator'},admin)).status,200)
  const operator = await login(limited)
  assert.equal((await post('/plans',{action:'move',site:'East',ids:[]},operator)).status,403)
  const old = await invite(dir,path,{},Date.now()-901000)
  const {code,id} = await invite(dir,path,{updates:true})
  assert.equal((await post('/enroll',{},null)).status,401)
  assert.equal((await post('/deploy',{},null)).status,401)
  const registration = {code,name:'Lobby',site:'서울',device:id}
  assert.equal((await post('/enroll',{...registration,device:'not-this-pair'},admin)).status,409)
  assert.equal((await post('/enroll',registration,operator)).status,403)
  assert.equal((await post('/enroll',{...registration,code:old.code},admin)).status,409)
  assert.equal((await post('/enroll',{...registration,name:'../bad'},admin)).status,409)
  const race = await Promise.all([1,2].map(()=>post('/enroll',registration,admin)))
  assert.deepEqual(race.map(r=>r.status).sort(),[201,409])
  assert.equal((await post('/enroll',registration,admin)).status,409)
  assert.equal((await post('/enroll',{...registration,code:(await invite(dir,path)).code},admin)).status,409)
  let device
  for (let i=0;i<60;i++) {
    ;[device] = await get(admin)
    if (device.state==='idle') break
    await delay(50)
  }
  assert.equal(device.state,'idle')
  assert.equal(device.id,id)
  assert.equal((await get(operator))[0].update,undefined)
  const request = {id,from:null,previous:null,target:device.update.revision,digest:device.update.digest}
  assert.equal((await post('/deploy',request,operator)).status,403)
  assert.equal((await post('/deploy',{...request,target:'other'},admin)).status,409)
  const agent = new DeveloperAgent(req=>callDevice(req,developer),readFileSync(developer.SHARES_RELEASE_SIGN_FILE))
  const baseline = await compileWat(readFileSync(new URL('../examples/kiosk.baseline.wat',import.meta.url),'utf8'))
  await agent.release('baseline',baseline.template)
  assert.equal((await post('/deploy',request,admin)).status,409)
  assert.equal((await agent.status()).active,'baseline')
  for (let i=0;i<60;i++) {
    if ((await get(admin))[0].active==='baseline') break
    await delay(50)
  }
  Object.assign(request,{from:'baseline',previous:baseline.digest})
  assert.equal((await post('/deploy',request,admin)).status,204)
  const [active] = await get(admin)
  assert.equal(active.active,'repaired')
  assert.equal(active.digest,request.digest)
  assert.equal(active.attempt.result,'verified')
  assert.equal(active.prior.revision,'baseline')
  assert.equal(active.prior.id,undefined)
  assert.equal((await get(operator))[0].prior,undefined)
  assert.equal((await post('/rollback',request,operator)).status,403)
  assert.equal((await post('/batch',{action:'deploy',items:[request]},operator)).status,403)
  assert.equal((await post('/batch',{action:'deploy',items:[request,request]},admin)).status,409)
  assert.equal((await agent.exchange({op:'rollback',signature:'invalid'})).ok,false)
  assert.equal(active.price,'12.50')
  assert.equal((await post('/deploy',request,admin)).status,409)
  await app.close()
  app = await startCenter(dir,{},[],0)
  const restoredToken = await login(credentials)
  const [persisted] = await get(restoredToken)
  const audit = token=>fetch(app.url+'/audit',{headers:{'X-ShareS':'dashboard',Authorization:'Bearer '+token}})
  const events = await (await audit(restoredToken)).json()
  assert.ok(events.some(r=>r.action==='deploy' && r.result==='verified' && r.actor==='manager'))
  assert.ok(events.some(r=>r.action==='deploy' && r.result==='denied' && r.actor==='tech'))
  assert.ok(events.some(r=>r.action==='create' && r.role==='operator'))
  for (const secret of [credentials.password,code,admin,limited.password,app.url,path])
    assert.ok(!JSON.stringify(events).includes(secret))
  assert.equal((await audit(await login(limited))).status,403)
  assert.equal(persisted.attempt.actor,'manager')
  assert.equal(persisted.id,id)
  await app.close()
  const faulty = {SHARES_KIOSK_WAT:fileURLToPath(new URL('../examples/kiosk.broken.wat',import.meta.url)),SHARES_KIOSK_REVISION:'bad-pricing'}
  app = await startCenter(dir,faulty,[],0)
  const fresh = await login(credentials)
  let latest
  for (let i=0;i<60;i++) {
    latest = (await get(fresh))[0]
    if (latest.state==='online') break
    await delay(50)
  }
  assert.equal(latest.active,'repaired')
  const bad = {id,from:latest.active,previous:latest.digest,target:latest.update.revision,digest:latest.update.digest}
  assert.equal((await post('/deploy',bad,fresh)).status,409)
  assert.equal((await get(fresh))[0].attempt.result,'rejected')
  assert.equal((await agent.status()).digest,request.digest)
  const undo = {id,from:active.active,previous:active.digest,target:'baseline',digest:baseline.digest}
  assert.equal((await post('/rollback',{...undo,digest:request.digest},fresh)).status,409)
  assert.equal((await post('/rollback',undo,fresh)).status,204)
  assert.equal((await post('/rollback',undo,fresh)).status,409)
  assert.equal((await agent.status()).digest,baseline.digest)
  await app.close()
  const readonly = join(path,'readonly')
  app = await startCenter(readonly,{},[],0)
  const observer = await login({...credentials,code:app.setup})
  const readOnlyCode = (await invite(readonly,path)).code
  assert.equal((await post('/enroll',{...registration,code:readOnlyCode,updates:true},observer)).status,201)
  assert.equal((await post('/deploy',request,observer)).status,403)
  assert.equal((await get(observer))[0].update,undefined)
  await app.close()
  app = await startCenter(dir,tls,['--https',address],0)
  const send = (origin)=>new Promise((resolve,reject)=>{
    const req = tlsRequest(app.url+'/login',{method:'POST',ca:readFileSync(field.SHARES_CA_FILE),
      headers:{origin,'X-ShareS':'dashboard','Content-Type':'application/json'}},res=>{
      res.resume()
      resolve(res.statusCode)
    })
    req.on('error',reject)
    req.end(JSON.stringify(credentials))
  })
  assert.equal(await send('http://127.0.0.1'),403)
  assert.equal(await send(app.url),200)
})

test('only the host selects the staged kiosk module and revision',async()=>{
  assert.equal((await stage()).revision,'repaired')
  await assert.rejects(stage({SHARES_KIOSK_REVISION:'missing'}))
  const file = fileURLToPath(new URL('../examples/kiosk.baseline.wat',import.meta.url))
  await assert.rejects(stage({SHARES_KIOSK_WAT:file,SHARES_KIOSK_REVISION:'bad build'}))
  assert.equal((await stage({SHARES_KIOSK_WAT:file,SHARES_KIOSK_REVISION:'jan-2'})).revision,'jan-2')
})

test('two pinned agents update and roll back as a batch, including partial failure and host readings',{skip},async t=>{
  const roots=[], agents=[]
  let app
  t.after(async()=>{
    await app?.close()
    for (const {field,listener} of agents) {
      await new Promise(done=>listener.close(done))
      await field.close()
    }
  })
  for (const name of ['North','South']) {
    const port=reservePort()
    port.listen(0,'127.0.0.1')
    await once(port,'listening')
    const number=port.address().port
    await new Promise(done=>port.close(done))
    const pair=pairedFixture(t,'127.0.0.1',number)
    const field=new FieldAgent(readFileSync(pair.field.SHARES_RELEASE_VERIFY_FILE))
    const listener=listenForDevice('--lan',field,pair.field)
    await once(listener,'listening')
    agents.push({field,listener})
    roots.push(pair.path)
    const writer=new DeveloperAgent(r=>callDevice(r,pair.developer),readFileSync(pair.developer.SHARES_RELEASE_SIGN_FILE))
    const build=await compileWat(readFileSync(new URL('../examples/kiosk.baseline.wat',import.meta.url),'utf8'))
    assert.equal((await writer.release(name,build.template)).ok,true)
  }
  const root = join(roots[0],'control')
  app=await startCenter(root,{},[],0)
  const credentials={name:'siteadmin',password:randomUUID()}
  const headers={'X-ShareS':'dashboard','Content-Type':'application/json'}
  async function signIn() {
    headers.origin=app.url
    delete headers.Authorization
    const reply=await post('/login',{...credentials,code:app.setup})
    assert.equal(reply.status,200)
    headers.Authorization='Bearer '+(await reply.json()).token
  }
  const post=(route,data)=>fetch(app.url+route,{headers,method:'POST',body:JSON.stringify(data)})
  const get=async (route='/fleet')=>(await fetch(app.url+route,{headers})).json()
  await signIn()
  for (const [index,path] of roots.entries()) {
    const {code,id}=await invite(root,path,{updates:true})
    assert.equal((await post('/enroll',{code,device:id,site:'HQ',name:'Desk '+index})).status,201)
  }
  let devices
  for (let i=0;i<90;i++) {
    devices=await get()
    if (devices.every(d=>d.state==='online' && Number.isFinite(d.resources?.cpu) && Number.isFinite(d.resources.disk))) break
    await delay(80)
  }
  assert.equal(devices.length,2)
  for (const device of devices) {
    assert.deepEqual(Object.keys(device.resources).sort(),['cpu','disk','memory'])
    for (const n of Object.values(device.resources)) assert.ok(Number.isFinite(n) && n>=0 && n<=100)
  }
  function item(d,goal) {
    return {id:d.id,from:d.active,previous:d.digest,target:goal.revision,digest:goal.digest}
  }
  const deploy=devices.map(d=>item(d,d.update))
  const apply=async (action,items)=>{
    const reply=await post('/batch',{action,items})
    assert.equal(reply.status,200)
    return reply.json()
  }
  const first=await apply('deploy',deploy)
  assert.deepEqual(first.results.map(row=>row.result),['verified','verified'])
  const after=await get()
  assert.ok(after.every(d=>d.active==='repaired' && d.price==='12.50'))
  const rollback=after.map(d=>item(d,d.prior))
  const second=await apply('rollback',rollback)
  assert.deepEqual(second.results.map(row=>row.result),['verified','verified'])
  assert.deepEqual((await get()).map(d=>d.active),['North','South'])
  const partial=await apply('deploy',[deploy[0],{...deploy[1],from:'stale'}])
  assert.deepEqual(partial.results.map(row=>row.result),['verified','stale'])
  assert.deepEqual((await get()).map(d=>d.active),['repaired','South'])
  const ids=devices.map(d=>d.id)
  assert.equal((await post('/plans',{action:'move',site:'인천',ids})).status,200)
  assert.ok((await get()).every(d=>d.site==='인천'))
  // The longer exercise uses the same requests and real-time clock, with no browser open.
  const seconds=Number(process.env.SHARES_SCHEDULE_TEST_SECONDS || 2)
  assert.ok(Number.isInteger(seconds) && seconds>=2 && seconds<=86400)
  const schedule={action:'schedule',site:'인천',items:[deploy[1]],at:Date.now()+seconds*1000}
  assert.equal((await post('/plans',{...schedule,site:'HQ'})).status,409)
  assert.equal((await post('/plans',schedule)).status,200)
  const rounds=seconds>=600 ? 6:1
  for (let n=1;n<=rounds;n++) {
    await app.close()
    app=await startCenter(root,{},[],0)
    await signIn()
    const expected=schedule.at-seconds*1000*(1-n/rounds)
    if (seconds>=600) {
      assert.equal((await get('/plans'))[0].state,'pending')
      while (Date.now()+6000<expected) {
        await delay(5000)
        const live=await get()
        assert.equal(live.length,2)
        assert.ok(live.every(d=>d.state==='online' && d.site==='인천' && d.price==='12.50'))
        assert.equal(live.find(d=>d.id===ids[1]).active,'South')
      }
      console.log(JSON.stringify({round:n,seconds,at:new Date().toISOString(),pending:true}))
    }
    await delay(Math.max(0,expected-Date.now()))
  }
  for (let i=0;i<100 && (await get('/plans'))[0].state!=='verified';i++) await delay(100)
  assert.equal((await get('/plans'))[0].results[0].result,'verified')
  assert.equal((await get()).find(d=>d.id===ids[1]).active,'repaired')
  assert.ok((await get()).every(d=>d.site==='인천'))
  const history=await get('/audit')
  assert.equal(history.filter(e=>e.batch===first.batch && e.result==='verified').length,2)
  assert.equal(history.filter(e=>e.batch===second.batch && e.action==='rollback' && e.result==='verified').length,2)
})

test('routed connections require an explicit private pair, expected source address and pinned management identity',{skip},async t=>{
  for (const addr of ['0.0.0.0','1.1.1.1','100.128.0.1','100.63.1.1','localhost']) assert.equal(privateAddress(addr),false)
  for (const addr of ['10.2.1.3','172.25.1.2','100.127.128.7','100.64.0.1']) assert.equal(privateAddress(addr),true)
  const pair=pairedFixture(t,'127.0.0.1')
  const client={...pair.developer,SHARES_CENTER_ADDRESS:'127.0.0.1'}
  const good=new X509Certificate(readFileSync(client.SHARES_CERT_FILE)).fingerprint256.replaceAll(':','').toLowerCase()
  const env={...pair.field,SHARES_CENTER_ADDRESS:'127.0.0.1',SHARES_CENTER_FINGERPRINT:good}
  const device={handle:async()=>({ok:true})}
  assert.throws(()=>listenForDevice('--external',device,pair.field))
  assert.throws(()=>listenForDevice('--lan',device,env))
  for (const [overrides,valid] of [[{SHARES_CENTER_FINGERPRINT:'0'.repeat(64)},false],[{SHARES_CENTER_ADDRESS:'10.1.1.3'},false],[{},true]]) {
    const socket=reservePort()
    socket.listen(0,'127.0.0.1')
    await once(socket,'listening')
    client.SHARES_PORT=String(socket.address().port)
    await new Promise(done=>socket.close(done))
    const server=listenForDevice('--external',device,{...env,...overrides,SHARES_PORT:client.SHARES_PORT})
    await once(server,'listening')
    try {
      const result=callDevice({op:'status'},client)
      if (valid) assert.equal((await result).ok,true)
      else await assert.rejects(result)
    } finally { await new Promise(done=>server.close(done)) }
  }
})

test('a field restart verifies both stored versions, rejects damaged files and refreshes the rollback nonce',{skip},async t=>{
  const {path,field,developer}=pairedFixture(t,'127.0.0.1')
  const stateFile=join(path,'shares-state.json')
  const create=()=>new FieldAgent(readFileSync(field.SHARES_RELEASE_VERIFY_FILE),{stateFile})
  let agent=create()
  t.after(()=>agent.close())
  const writer=new DeveloperAgent(r=>agent.handle(r),readFileSync(developer.SHARES_RELEASE_SIGN_FILE))
  for (const name of ['baseline','repaired']) {
    const build=await compileWat(readFileSync(new URL('../examples/kiosk.'+name+'.wat',import.meta.url),'utf8'))
    assert.equal((await writer.release(name,build.template)).ok,true)
  }
  const status=()=>agent.handle({op:'status',dashboard:true})
  const before=await status()
  await agent.close()
  agent=create()
  await agent.boot()
  const after=await status()
  assert.equal(after.digest,before.digest)
  assert.equal(after.prior.digest,before.prior.digest)
  assert.notEqual(after.prior.id,before.prior.id)
  assert.deepEqual(after.versions.map(r=>r.change),['restart','deploy','deploy'])
  await agent.close()
  const data=readFileSync(stateFile,'utf8')
  for (const key of ['current','previous']) {
    const broken=JSON.parse(data)
    broken[key].digest='0'.repeat(64)
    writeFileSync(stateFile,JSON.stringify(broken))
    agent=create()
    await assert.rejects(agent.boot())
    await agent.close()
  }
})

test('the paired pilot CLI sends only pinned status requests and omits identifying data',{skip},async t=>{
  const port=reservePort()
  port.listen(0,'127.0.0.1')
  await once(port,'listening')
  const number=port.address().port
  await new Promise(done=>port.close(done))
  const {path,field}=pairedFixture(t,'127.0.0.1',number)
  const received=[]
  const listener=listenForDevice('--lan',{handle:async request=>{
    received.push(request)
    return {ok:true,active:null,versions:[{revision:'sensitive'}]}
  }},field)
  await once(listener,'listening')
  t.after(()=>new Promise(done=>listener.close(done)))
  const script=fileURLToPath(new URL('../tools/pilot.mjs',import.meta.url))
  const {stdout}=await promisify(execFile)(process.execPath,[script,'--pair',path,'--checks','1'],{windowsHide:true})
  assert.deepEqual(received,[{op:'status',dashboard:true}])
  assert.equal(JSON.parse(stdout).result,'connected-empty')
  assert.doesNotMatch(stdout,/127\.0|sensitive|shares-pair|pem/)
})
