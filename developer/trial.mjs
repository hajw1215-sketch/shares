// Run one signed repair trial against an empty paired test kiosk.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir, networkInterfaces } from 'node:os';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { compileWat, readSmallText } from './wat.mjs';
import { callDevice } from '../shared/network.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const USAGE = [
  'Empty paired test device with a bundled repair: node developer/trial.mjs --pair <pair-root> --drill',
  'Local sample without a model: node developer/trial.mjs --local --sample',
  'Codex on an empty test device: node developer/trial.mjs --ai (--local | --pair <pair-root>)',
].join('\n');
const WINDOWS = process.platform === 'win32';
const FILES = ['SHARES_CA_FILE', 'SHARES_CERT_FILE', 'SHARES_KEY_FILE'];
const MAX_OUTPUT_BYTES = 64 * 1024;
const FIELD_READY = 'Kiosk listener ready.';

function within(root, target) {
  const child = relative(root, target);
  return child !== '' && child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child);
}

async function rolePath(root, name) {
  if (!name || isAbsolute(name) || !within(root, resolve(root, name))) throw new Error('Invalid pairing path.');
  const target = await realpath(resolve(root, name));
  if (!within(root, target)) throw new Error('Pairing path escapes its role directory.');
  return target;
}

export async function pairedEnvironment(root, role, readOnly = false) {
  const directory = await rolePath(root, role);
  const config = parseEnv(await readSmallText(await rolePath(directory, role + '.env')));
  const developer = role === 'developer';
  const settings = developer
    ? ['SHARES_PORT', 'SHARES_PEER', 'SHARES_DEVICE_FINGERPRINT']
    : ['SHARES_PORT', 'SHARES_BIND_ADDRESS'];
  const env = Object.fromEntries(settings.map(key => [key, config[key] ?? '']));
  if (config.SHARES_CENTER_ADDRESS) {
    env.SHARES_CENTER_ADDRESS = config.SHARES_CENTER_ADDRESS;
    if (!developer) env.SHARES_CENTER_FINGERPRINT = config.SHARES_CENTER_FINGERPRINT;
  }
  const release = developer ? 'SHARES_RELEASE_SIGN_FILE' : 'SHARES_RELEASE_VERIFY_FILE';
  for (const key of (readOnly ? FILES : [...FILES, release])) env[key] = await rolePath(directory, config[key]);
  return { directory, env };
}

function manageProcesses() {
  const active = new Set();
  let cancelled = false;

  function launch(command, args, options = {}) {
    if (cancelled) throw new Error('Trial interrupted.');
    const child = spawn(command, args, {
      ...options, windowsHide: true, detached: !WINDOWS, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let ending;
    const done = new Promise(resolve => {
      child.once('error', () => resolve({ code: null }));
      child.once('close', code => resolve({ code }));
    });
    const task = {
      child,
      done,
      stop() {
        ending ??= (async () => {
          if (!active.has(task) || !child.pid) return;
          if (WINDOWS) {
            const system = process.env.SystemRoot ?? process.env.WINDIR;
            const taskkill = system ? join(system, 'System32', 'taskkill.exe') : 'taskkill.exe';
            const result = spawnSync(taskkill, ['/PID', String(child.pid), '/T', '/F'],
              { stdio: 'ignore', windowsHide: true, timeout: 5000 });
            if (result.status !== 0) child.kill();
          } else {
            try {
              process.kill(-child.pid, 'SIGKILL');
            } catch (error) {
              if (error.code !== 'ESRCH') throw error;
            }
          }
          await done;
        })();
        return ending;
      },
    };
    active.add(task);
    void done.then(() => active.delete(task));
    return task;
  }

  const stopAll = () => Promise.allSettled([...active].map(task => task.stop()));
  const interrupt = () => {
    cancelled = true;
    void stopAll();
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  return {
    launch,
    async close() {
      await stopAll();
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
    },
  };
}

async function capture(task, timeoutMs, saveOutput = true) {
  const { child, done } = task;
  const chunks = [];
  let length = 0;
  child.stderr.resume();
  child.stdout.on('data', chunk => {
    if (!saveOutput) return;
    length += chunk.length;
    if (length > MAX_OUTPUT_BYTES) void task.stop().catch(() => {});
    else chunks.push(chunk);
  });
  const timeout = setTimeout(() => { void task.stop().catch(() => {}); }, timeoutMs);
  try {
    const result = await done;
    if (result.code !== 0 || length > MAX_OUTPUT_BYTES) throw new Error('Trial subprocess failed.');
    return Buffer.concat(chunks).toString('utf8');
  } finally {
    clearTimeout(timeout);
  }
}

async function waitForField(task) {
  let timer;
  const output = task.child.stderr;
  output.setEncoding('utf8');
  task.child.stdout.resume();
  let tail = '';
  function detect(chunk) {
    tail = (tail + chunk).slice(-512);
    if (tail.includes(FIELD_READY)) ready();
  }
  let ready;
  const started = new Promise(resolve => { ready = resolve; });
  output.on('data', detect);
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Timed out waiting for the local field listener.')), 8000);
    });
    await Promise.race([started, timeout, task.done.then(() => {
      throw new Error('The local field listener stopped before startup.');
    })]);
  } finally {
    clearTimeout(timer);
    output.off('data', detect);
    output.resume();
  }
}

async function localPair(processes, pair) {
  const address = Object.values(networkInterfaces()).flat().find(item => item?.internal && item.family === 'IPv4')?.address;
  if (!address) throw new Error('No IPv4 loopback interface is available.');
  const reservation = createServer(socket => socket.destroy());
  const python = process.env.SHARES_TEST_PYTHON || (WINDOWS ? 'python' : 'python3');
  reservation.listen({ port: 0, host: address, exclusive: true });
  await once(reservation, 'listening');
  try {
    const port = String(reservation.address().port);
    await capture(processes.launch(python,
      [join(checkout, 'tools', 'pair.py'), '--address', address, '--port', port, '--out', pair]),
      20_000, false);
  } finally {
    await new Promise(resolveClose => reservation.close(resolveClose));
  }
  const { directory, env } = await pairedEnvironment(pair, 'field');
  const entry = await rolePath(directory, join('app', 'field', 'main.mjs'));
  const system = process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};
  const task = processes.launch(process.execPath, [entry, '--lan'], { cwd: directory, env: { ...system, ...env } });
  await waitForField(task);
}

function parseCommand(args) {
  if (args.length === 1 && args[0] === '--help') return null;
  if (args.includes('--drill')) {
    if (args.length !== 3 || args[0] !== '--pair' || !args[1] || args[1].startsWith('--')
        || args[2] !== '--drill') throw new Error(USAGE);
    return { pair: args[1], sample: true, drill: true };
  }
  if (args.includes('--sample')) {
    if (args.length !== 2 || !args.includes('--local')) throw new Error(USAGE);
    return { local: true, sample: true };
  }
  if (!args.includes('--ai')) throw new Error('Add --ai for Codex or use --local --sample for a bundled repair. ' + USAGE);
  const mode = args.filter(value => value !== '--ai');
  if (args.length !== mode.length + 1) throw new Error(USAGE);
  if (mode.length === 1 && mode[0] === '--local') return { local: true };
  if (mode.length === 2 && mode[0] === '--pair' && !mode[1].startsWith('--')) return { pair: mode[1] };
  throw new Error(USAGE);
}

function matchedFailure(test, diagnosis) {
  return test.checks.find(check => check.qty === diagnosis.qty && check.unitCents === diagnosis.unitCents
    && check.discountCents === diagnosis.discountCents && check.expected === diagnosis.expected
    && check.actual === check.expected);
}

export function summarizeTrial({ local, sample = false, drill = false, artifacts, seed, diagnosed, fixed, verified, compiled }) {
  const { diagnosis } = diagnosed;
  const corrected = matchedFailure(verified.test, diagnosis);
  if (diagnosed.recovered.status.active !== seed.revision
      || diagnosed.recovered.status.digest !== seed.releaseDigest
      || (drill ? local || !sample : sample && !local) || fixed.sourceOrigin !== (sample ? 'bundled-wat' : 'codex-cli')
      || compiled.sourceSha256 !== fixed.sourceSha256
      || fixed.revision === seed.revision || fixed.revision === diagnosed.failed
      || (sample && compiled.digest === seed.releaseDigest)
      || compiled.digest !== fixed.releaseDigest || compiled.digest === diagnosed.failedDigest
      || verified.status.active !== fixed.revision || verified.status.digest !== compiled.digest
      || !matchedFailure(fixed.test, diagnosis) || !corrected) {
    throw new Error('Cannot match the repaired release and exact failing input to the device readback.');
  }
  return {
    mode: local ? 'loopback' : 'paired-test-device',
    sourceOrigin: fixed.sourceOrigin,
    baseline: { revision: seed.revision, digest: seed.releaseDigest, checksPassed: seed.test.checks.length },
    rejected: { revision: diagnosed.failed, digest: diagnosed.failedDigest, ...diagnosis,
      restored: diagnosed.recovered.status.active },
    verified: { active: verified.status.active, digest: compiled.digest, sourceSha256: compiled.sourceSha256,
      rendered: verified.status.rendered, checksPassed: verified.test.checks.length, corrected },
    ...(artifacts ? { artifacts } : {}),
  };
}

async function trial(options) {
  const processes = manageProcesses();
  let privateRoot;
  let artifacts;
  let stage = 'setup';
  try {
    let pair;
    if (options.local) {
      privateRoot = await mkdtemp(join(await realpath(homedir()), 'shares-trial-'));
      pair = join(privateRoot, 'pair');
      await localPair(processes, pair);
    } else {
      pair = await realpath(options.pair);
      if (pair === resolve(checkout) || within(checkout, pair)) throw new Error('The pair must be outside the checkout.');
    }
    const { directory, env: identity } = await pairedEnvironment(pair, 'developer');
    if (options.drill) {
      stage = 'drill';
      const ready = await callDevice({ op: 'drillReady' }, identity);
      if (ready?.ok !== true || ready.ready !== true) throw Error();
    }
    const work = await mkdtemp(join(directory, 'trial-'));
    const receipt = join(work, 'diagnosis.json');
    const wat = options.sample ? join(checkout, 'examples', 'kiosk.repaired.wat') : join(work, 'fixed.wat');
    if (!options.local) artifacts = 'developer/' + basename(work) + '/';
    const env = { ...process.env, ...identity, NODE_OPTIONS: '' };
    async function repair(name, ...args) {
      stage = name;
      const task = processes.launch(process.execPath, [join(checkout, 'developer', 'repair.mjs'), name, ...args],
        { cwd: directory, env });
      return JSON.parse(await capture(task, name === 'auto' ? 160_000 : 30_000));
    }
    const suffix = basename(work).slice('trial-'.length);
    const revisions = ['baseline', 'broken', 'fixed'].map(label => label + '-' + suffix);
    const seed = await repair('seed', revisions[0], join(checkout, 'examples', 'kiosk.baseline.wat'));
    const diagnosed = await repair('diagnose', revisions[1], join(checkout, 'examples', 'kiosk.broken.wat'), receipt);
    const fixed = options.sample
      ? { ...await repair('apply', receipt, revisions[2], wat), sourceOrigin: 'bundled-wat' }
      : await repair('auto', receipt, revisions[2], wat);
    const verified = await repair('verify', revisions[2], wat);
    return summarizeTrial({
      local: options.local, sample: options.sample, drill: options.drill, artifacts, seed, diagnosed, fixed, verified,
      compiled: await compileWat(await readSmallText(wat)),
    });
  } catch {
    const guidance = {
      setup: 'Check the paired directory or the local Python/cryptography and loopback listener.',
      drill: 'Check the pairing and start an empty v1.5.0 field agent with --lan --drill.',
      seed: 'Confirm the paired test device is empty and reachable.',
      diagnose: 'Inspect device status and use recover if a receipt was created.',
      apply: 'Check the bundled repair and the failed pricing case.',
      auto: 'Check Codex authentication and model access. Verify device status before another release.',
      verify: 'Compare the saved WAT with the live revision and exact pricing case.',
    };
    throw new Error('Trial stopped during ' + stage + '. ' + guidance[stage]
      + (artifacts ? ' Trial artifacts are under ' + artifacts : ''));
  } finally {
    await processes.close();
    if (privateRoot) {
      await rm(privateRoot, { recursive: true, force: true }).catch(() => {
        throw new Error('Could not remove the local trial directory.');
      });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseCommand(process.argv.slice(2));
    console.log(options ? JSON.stringify(await trial(options), null, 2) : USAGE);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
