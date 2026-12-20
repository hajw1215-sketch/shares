// Verify signed releases and keep a healthy kiosk live while testing candidates.
import { fork } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isQuoteApp } from '../shared/app.mjs';
import { checkpoint } from './state.mjs';
import { sampler } from './metrics.mjs';
import { verifyRelease, verifyRollback } from '../shared/protocol.mjs';

const CHILD = fileURLToPath(new URL('./kiosk.mjs', import.meta.url));
const LIMIT = 50;
const TIMEOUT_MS = 2000;
const LOG_MESSAGE_JSON_BYTES = 256;
const MAX_I32 = 0x7fffffff;

function boundedLogMessage(value) {
  let result = '';
  for (const character of String(value)) {
    const candidate = result + character;
    if (Buffer.byteLength(JSON.stringify(candidate), 'utf8') > LOG_MESSAGE_JSON_BYTES) break;
    result = candidate;
  }
  return result;
}

function isAlive(child) {
  return child?.connected && !child.killed && child.exitCode === null && child.signalCode === null;
}

function validQuoteInput(input) {
  return Array.isArray(input) && input.length === 3
    && [...input].every(value => Number.isInteger(value) && value >= 0 && value <= MAX_I32)
    && input[0] * input[1] <= MAX_I32;
}

function matchesReleaseIdentity(requested, revision, digest) {
  return requested !== null && typeof requested === 'object' && !Array.isArray(requested)
    && Object.keys(requested).length === 2
    && Object.hasOwn(requested, 'revision') && Object.hasOwn(requested, 'digest')
    && requested.revision === revision && requested.digest === digest;
}

export class FieldAgent {
  constructor(publicKey, { stateFile, allowRecovery = false, drill = false, autoRecover = false } = {}) {
    this.resources = sampler();
    this.allowRecovery = allowRecovery;
    this.drill = drill;
    this.autoRecover = autoRecover;
    this.policy = { phase: 'armed', attempts: 0, successes: 0 };
    this.nextAttempt = 0;
    this.stopReasons = new WeakMap();
    this.incident = null;
    this.packets = new WeakMap();
    this.publicKey = publicKey;
    this.store = stateFile ? checkpoint(stateFile,publicKey) : null;
    this.healthy = null;
    this.previousHealthy = null;
    this.lastQuoteFailure = null;
    this.rendered = null;
    this.entries = [];
    this.queue = Promise.resolve();
    this.child = null;
    this.nextId = 0;
    this.closed = false;
  }

  log(revision, message, digest) {
    const entry = { revision, message: boundedLogMessage(message) };
    if (digest) entry.digest = digest;
    this.entries.push(entry);
    if (this.entries.length > LIMIT) this.entries.shift();
  }

  logQuoteFailure(release, error, fallback) {
    if (release.digest && validQuoteInput(error.quoteInput)) {
      this.lastQuoteFailure = {
        revision: release.revision, digest: release.digest, input: [...error.quoteInput],
      };
    }
    this.log(release.revision, error.message || fallback, release.digest);
  }

  activeState() {
    if (!isAlive(this.child)) return { active: null, rendered: null };
    const state = { active: this.healthy?.revision ?? null, rendered: this.rendered };
    if (this.healthy?.digest) state.digest = this.healthy.digest;
    return state;
  }

  async boot() {
    const row = await this.store?.load();
    if (!row) return;
    const {active,prior,current,previous} = row;
    this.packets.set(active,Object.freeze(current));
    if (prior) this.packets.set(prior,Object.freeze(previous));
    await this.activate(active,'restart',prior);
    this.healthy=active;
    this.previousHealthy=prior;
    this.rollbackId=randomUUID();
  }

  async activate(release, change, prior=this.previousHealthy) {
    const env = {};
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    const candidate = fork(CHILD, [], {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env,
      execArgv: ['--max-old-space-size=48', '--max-semi-space-size=2'],
      windowsHide: true,
    });
    // The exchange handles request errors. Keep a listener for late exit/kill errors.
    candidate.on('error', () => {});
    try {
      const response = await this.exchange({ op: 'render', ...release, replay: this.lastQuoteFailure?.input }, candidate);
      const previous = this.child;
      if (!isAlive(candidate)) throw Error('Candidate exited');
      if (this.store && change) {
        if (response.rendered!=='Total 12.50' || !this.packets.has(release)) throw Error('Invalid durable release');
        await this.store.save(this.packets.get(release),this.packets.get(prior),change);
      }
      this.child = candidate;
      clearTimeout(this.restartTimer);
      const { attempts, successes } = this.policy;
      this.policy = { phase: 'armed', attempts, successes };
      if (this.autoRecover && release.digest) {
        candidate.once('exit', (code, signal) => {
          const reason = this.stopReasons.get(candidate) ?? (signal ? 'signal' : code === 0 ? 'exit' : 'error');
          this.enqueue(() => this.workerExited(candidate, reason));
        });
      }
      this.incident = null;
      this.rendered = response.rendered;
      if (isAlive(previous)) previous.kill();
    } catch (error) {
      if (isAlive(candidate)) candidate.kill();
      throw error;
    }
  }

  async exchange(request, child = this.child) {
    if (!isAlive(child)) throw new Error('Kiosk unavailable');
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      let finished = false;
      const finish = (error, result) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        child.off('message', onMessage);
        child.off('exit', onExit);
        child.off('error', onError);
        child.off('disconnect', onDisconnect);
        if (error) reject(error);
        else resolve(result);
      };
      const onMessage = (message) => {
        if (message?.id !== id) return;
        if (message.ok) {
          finish(null, message);
        } else {
          const error = new Error(message.message || 'Kiosk request failed');
          if (validQuoteInput(message.quoteInput)) error.quoteInput = message.quoteInput;
          finish(error);
        }
      };
      const onExit = () => finish(new Error('Kiosk exited'));
      const onError = () => finish(new Error('Kiosk error'));
      const onDisconnect = () => finish(new Error('Kiosk disconnected'));
      const timer = setTimeout(() => {
        this.stopReasons.set(child, 'timeout');
        child.kill();
        finish(new Error('Kiosk ' + request.op + ' timeout'));
      }, TIMEOUT_MS);
      child.on('message', onMessage);
      child.once('exit', onExit);
      child.once('error', onError);
      child.once('disconnect', onDisconnect);
      try {
        child.send({ id, ...request }, (error) => {
          if (error) finish(new Error('Kiosk communication failed'));
        });
      } catch {
        finish(new Error('Kiosk communication failed'));
      }
    });
  }

  // Only the local drill console and the sandbox call this method.
  stopForDrill() {
    if (!this.drill || !this.healthy?.digest || !isAlive(this.child)) return false;
    this.stopReasons.set(this.child, 'drill');
    if (this.child.kill()) return true;
    this.stopReasons.delete(this.child);
    return false;
  }

  // The field agent owns the timer. No network message can enable or rearm it.
  async workerExited(child, reason) {
    if (this.closed || child !== this.child || !this.healthy?.digest) return;
    await this.readStatus();
    const ticket = this.incident;
    if (!ticket || this.closed) return;
    const started = performance.now();
    const { attempts, successes } = this.policy;
    const held = started < this.nextAttempt;
    this.policy = { phase: held ? 'held' : 'pending', reason, attempts, successes,
      revision: ticket.revision, digest: ticket.digest };
    if (held) return; // Never schedule another attempt for this stop.
    this.restartTimer = setTimeout(() => this.enqueue(async () => {
      if (this.closed || child !== this.child || ticket !== this.incident) return;
      const incident = this.policy;
      this.nextAttempt = performance.now() + 60_000;
      const result = await this.resume({ op: 'resume', incident: ticket.id }, true);
      this.policy = { ...incident, attempts: attempts + 1, successes: successes + Number(result.ok),
        phase: result.ok ? 'verified' : 'failed', elapsedMs: Math.round(performance.now() - started) };
      if (!result.ok) this.nextAttempt = Infinity; // Require operator intervention.
    }), 3000);
  }

  handle(request) {
    return this.enqueue(() => this.dispatch(request));
  }

  enqueue(task) {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {});
    return result;
  }

  async readStatus() {
    if (!this.child && !this.healthy) return { ok: true, active: null, rendered: null };
    try {
      const { id, ...state } = await this.exchange({ op: 'status' });
      return state;
    } catch {
      const response = { ok: false, active: null, rendered: null, error: 'Kiosk unavailable' };
      if (!isAlive(this.child) && this.healthy?.digest && (this.allowRecovery || this.autoRecover)) {
        if (!this.incident) {
          const { revision, digest } = this.healthy;
          this.incident = { id: randomUUID(), revision, digest };
          this.log(revision, 'Worker stopped', digest);
        }
        response.recovery = { ...this.incident };
      }
      return response;
    }
  }

  // A recovery can only re-open the previously verified in-memory quote module.
  // Consume this incident before launching. A later failure needs a fresh observation.
  async resume(request, automatic = false) {
    const incident = this.incident;
    if (!(automatic ? this.autoRecover : this.allowRecovery) || !incident || isAlive(this.child) || !this.healthy?.digest
        || request.incident !== incident.id || Object.keys(request).length !== 2
        || this.healthy.revision !== incident.revision || this.healthy.digest !== incident.digest) {
      return { ok: false, error: 'Recovery unavailable or incident changed' };
    }
    this.incident = null;
    try {
      const packet = this.packets.get(this.healthy);
      const release = verifyRelease(packet, this.publicKey);
      if (packet.digest !== incident.digest || release.revision !== incident.revision) throw Error();
      await this.activate(this.healthy,automatic ? 'automatic':'manual');
      const state = await this.readStatus();
      if (!state.ok || state.active !== incident.revision || state.digest !== incident.digest
          || state.rendered !== 'Total 12.50') throw Error();
      if (!automatic && this.nextAttempt === Infinity) this.nextAttempt = 0;
      return state;
    } catch {
      if (!automatic && this.autoRecover) this.policy = { ...this.policy, phase: 'failed' };
      this.log(incident.revision, 'Recovery not confirmed', incident.digest);
      return { ok: false, error: 'Recovery not confirmed' };
    }
  }

  async restoreHealthy() {
    if (!this.healthy) return true;
    try {
      await this.activate(this.healthy,'fallback');
      return true;
    } catch (error) {
      if (error.quoteInput) this.logQuoteFailure(this.healthy, error, 'Restore render failed');
      else this.log(this.healthy.revision, 'Restore render failed', this.healthy.digest);
      this.healthy = null;
      this.previousHealthy = null;
      this.rendered = null;
      return false;
    }
  }

  async testActive() {
    if (!this.healthy?.digest) {
      return { ok: false, ...this.activeState(), error: 'No active quote app' };
    }
    if (!isAlive(this.child)) {
      return { ok: false, ...this.activeState(), error: 'Kiosk unavailable' };
    }
    try {
      const { id, ...result } = await this.exchange({ op: 'test', replay: this.lastQuoteFailure?.input });
      return result;
    } catch (error) {
      this.logQuoteFailure(this.healthy, error, 'Quote test failed');
      if (isAlive(this.child)) this.child.kill();
      this.child = null;
      this.rendered = null;
      this.healthy = this.previousHealthy;
      this.previousHealthy = null;
      const restored = await this.restoreHealthy();
      return { ok: false, ...this.activeState(), error: restored ? 'Quote test failed' : 'Quote test and restore failed' };
    }
  }

  prior() {
    const previous = this.previousHealthy;
    if (!this.rollbackId || !previous?.digest || !this.healthy?.digest ||
        !this.packets.has(previous) || !isAlive(this.child)) return null;
    return {id:this.rollbackId, revision:previous.revision, digest:previous.digest};
  }

  async rollback(request) {
    const prior = this.prior();
    const active = {revision:this.healthy?.revision, digest:this.healthy?.digest};
    if (!prior || !verifyRollback(active,prior,request.signature,this.publicKey))
      return {ok:false, ...this.activeState(), error:'Rollback unavailable'};
    try {
      const live = await this.readStatus();
      if (!live.ok || live.active!==active.revision || live.digest!==active.digest) throw Error();
      const packet = this.packets.get(this.previousHealthy);
      const candidate = verifyRelease(packet,this.publicKey);
      if (candidate.revision!==prior.revision || packet.digest!==prior.digest) throw Error();
      await this.activate(this.previousHealthy,'rollback',null);
      this.healthy = this.previousHealthy;
      this.previousHealthy = null;
      this.rollbackId = null;
      return {ok:true,...this.activeState()};
    } catch {
      return {ok:false,...this.activeState(),error:'Rollback declined'};
    }
  }

  async dispatch(request) {
    if (this.closed) return { ok: false, ...this.activeState(), error: 'Agent closed' };
    if (request?.op === 'drillReady') {
      return { ok: true, ready: this.drill && this.allowRecovery && !this.healthy && !this.child };
    }
    if (request?.op === 'logs') return { ok: true, entries: this.entries.map(entry => ({ ...entry })) };
    if (request?.op === 'status') {
      const status = await this.readStatus();
      if (request.dashboard===true) {
        try { status.resources = this.resources(); } catch { /* Optional host metrics. */ }
        if (this.store) status.versions=this.store.history();
        if (status.ok && this.prior()) status.prior = this.prior();
      }
      if (this.autoRecover) status.policy = { ...this.policy };
      if (!this.allowRecovery) delete status.recovery;
      return status;
    }
    if (request?.op === 'test') return this.testActive();
    if (request?.op === 'rollback') return this.rollback(request);
    if (request?.op === 'resume') return this.resume(request);
    if (request?.op !== 'release') return { ok: false, ...this.activeState(), error: 'Unknown operation' };

    if (Object.hasOwn(request, 'expectedActive')) {
      const { ok, error, ...observed } = await this.readStatus();
      if (!ok || !matchesReleaseIdentity(request.expectedActive, observed.active, observed.digest ?? null)) {
        return { ok: false, ...observed, error: error ?? 'Active release changed' };
      }
    }

    if (Object.hasOwn(request, 'expectedFailure')) {
      const failure = this.lastQuoteFailure;
      if (!failure || !matchesReleaseIdentity(request.expectedFailure, failure.revision, failure.digest)) {
        return { ok: false, ...this.activeState(), error: 'Quote failure changed' };
      }
    }

    let release;
    try {
      release = verifyRelease(request.packet, this.publicKey);
    } catch (error) {
      this.log(null, error.message || 'Verification failed');
      return { ok: false, ...this.activeState(), error: 'Release failed' };
    }
    if (isQuoteApp(release.template)) {
      release.digest = createHash('sha256').update(release.template).digest('hex');
      this.packets.set(release, Object.freeze({ ...request.packet }));
    }
    try {
      await this.activate(release,'deploy',this.healthy);
      this.previousHealthy = this.healthy;
      this.rollbackId = randomUUID();
      this.healthy = release;
      if (this.nextAttempt === Infinity) this.nextAttempt = 0;
      return { ok: true, ...this.activeState() };
    } catch (error) {
      this.logQuoteFailure(release, error, 'Release failed');
      const restored = isAlive(this.child) || (!this.autoRecover && await this.restoreHealthy());
      return { ok: false, ...this.activeState(), error: restored ? 'Release failed' : 'Release and restore failed' };
    }
  }

  async close() {
    this.closed = true;
    clearTimeout(this.restartTimer);
    await this.queue;
    const child = this.child;
    this.child = null;
    if (!isAlive(child)) return;
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, TIMEOUT_MS);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
      child.kill();
    });
  }
}
