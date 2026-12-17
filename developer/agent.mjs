// Turn developer actions into signed releases or scoped reads from the field agent.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { signRelease } from '../shared/protocol.mjs';
import { callDevice } from '../shared/network.mjs';

export class DeveloperAgent {
  constructor(exchange, signingKey) {
    this.exchange = exchange;
    this.signingKey = signingKey;
  }

  release(revision, template, expectedActive, expectedFailure) {
    const packet = signRelease(revision, template, this.signingKey);
    const request = { op: 'release', packet };
    if (expectedActive !== undefined) request.expectedActive = expectedActive;
    if (expectedFailure !== undefined) request.expectedFailure = expectedFailure;
    return this.exchange(request);
  }

  logs() { return this.exchange({ op: 'logs' }); }

  status() { return this.exchange({ op: 'status' }); }

  test() { return this.exchange({ op: 'test' }); }
}

async function command(args) {
  const [op, revision, filename] = args;
  if (args.length === 1 && ['status', 'logs', 'test'].includes(op)) return callDevice({ op });
  if (op !== 'release' || args.length !== 3) {
    throw new Error('Use status, logs, test or release <revision> <template-file>.');
  }
  const key = readFileSync(process.env.SHARES_RELEASE_SIGN_FILE);
  const agent = new DeveloperAgent(callDevice, key);
  const template = readFileSync(filename, 'utf8').replace(/\r?\n$/u, '');
  return agent.release(revision, template);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const reply = await command(process.argv.slice(2));
    console.log(JSON.stringify(reply));
    if (!reply.ok) process.exitCode = 1;
  } catch {
    console.error('Request failed. Check the command, release file and TLS settings.');
    process.exitCode = 1;
  }
}
