// Sign and verify release text and frame bounded JSON messages.
import {
  constants, createHash, createPrivateKey, createPublicKey, KeyObject, sign, verify,
} from 'node:crypto';
import { TextDecoder } from 'node:util';

import { decodeQuoteApp, isQuoteApp, MAX_RELEASE_BYTES } from './app.mjs';
const MAX_LINE_BYTES = 32 * 1024;
const RELEASE_FIELDS = ['revision', 'template', 'digest', 'signature'];
const PADDING = constants.RSA_PKCS1_PADDING;

function checkReleaseText(revision, template) {
  if (typeof revision !== 'string' || revision.length < 1 || revision.length > 64
      || !/^[a-z0-9]/i.test(revision) || /[^a-z0-9._-]/i.test(revision)) {
    throw new TypeError('Invalid release revision');
  }
  if (typeof template !== 'string' || template.length < 1 || template.length > MAX_RELEASE_BYTES
      || Buffer.byteLength(template, 'utf8') > MAX_RELEASE_BYTES || /[\p{C}\p{Zl}\p{Zp}]/u.test(template)) {
    throw new TypeError('Invalid release template');
  }
  if (isQuoteApp(template)) decodeQuoteApp(template);
}

function rsaKey(input, type) {
  let key = input;
  if (Buffer.isBuffer(input)) {
    try {
      if (type === 'public' && !/^\s*-----BEGIN ((?:RSA )?PUBLIC KEY)-----\r?\n(?:[A-Za-z0-9+/=]+\r?\n)+-----END \1-----\s*$/u.test(input.toString('utf8'))) {
        throw new TypeError('Expected public PEM');
      }
      key = type === 'private' ? createPrivateKey(input) : createPublicKey(input);
    } catch {
      throw new TypeError('Invalid release key');
    }
  }
  if (!(key instanceof KeyObject) || key.type !== type || key.asymmetricKeyType !== 'rsa'
      || !(key.asymmetricKeyDetails?.modulusLength >= 2048)) {
    throw new TypeError('Expected an RSA release key of at least 2048 bits');
  }
  return key;
}

export function readVerificationKey(input) {
  return rsaKey(input, 'public');
}

function sha256Template(template) {
  return createHash('sha256').update(template, 'utf8').digest('hex');
}

function releaseStatement(revision, digest) {
  return Buffer.from(JSON.stringify(['shares-release-v1', revision, digest]), 'utf8');
}

// A rollback approval binds the active build and a single agent-held predecessor.
// Domain separation keeps approvals distinct from executable release packets.
function rollbackStatement(active, prior) {
  return Buffer.from(JSON.stringify(['shares-rollback-v1',active.revision,active.digest,
    prior.revision,prior.digest,prior.id]));
}

export function signRollback(active,prior,privateKey) {
  return sign('sha256',rollbackStatement(active,prior),rsaKey(privateKey,'private')).toString('base64');
}

export function verifyRollback(active,prior,signature,publicKey) {
  return typeof signature==='string' && verify('sha256',rollbackStatement(active,prior),
    rsaKey(publicKey,'public'),Buffer.from(signature,'base64'));
}

export function signRelease(revision, template, privateKey) {
  checkReleaseText(revision, template);
  const key = rsaKey(privateKey, 'private');
  const digest = sha256Template(template);
  const signature = sign('sha256', releaseStatement(revision, digest), { key, padding: PADDING });
  return { revision, template, digest, signature: signature.toString('base64') };
}

export function verifyRelease(packet, publicKey) {
  if (packet === null || typeof packet !== 'object' || Array.isArray(packet)) {
    throw new TypeError('Invalid release packet fields');
  }
  const fields = Reflect.ownKeys(packet);
  if (fields.length !== RELEASE_FIELDS.length || fields.some(field => !RELEASE_FIELDS.includes(field))) {
    throw new TypeError('Invalid release packet fields');
  }
  const { revision, template, digest, signature } = packet;
  checkReleaseText(revision, template);
  if (digest !== sha256Template(template)) {
    throw new Error('Release digest verification failed');
  }

  const key = rsaKey(publicKey, 'public');
  const expectedBytes = Math.ceil(key.asymmetricKeyDetails.modulusLength / 8);
  if (typeof signature !== 'string' || signature.length !== Math.ceil(expectedBytes / 3) * 4) {
    throw new TypeError('Invalid release signature encoding');
  }
  const signatureBytes = Buffer.from(signature, 'base64');
  if (signatureBytes.length !== expectedBytes || signatureBytes.toString('base64') !== signature) {
    throw new TypeError('Invalid release signature encoding');
  }
  if (!verify('sha256', releaseStatement(revision, digest), { key, padding: PADDING }, signatureBytes)) {
    throw new Error('Release signature verification failed');
  }
  return { revision, template };
}

export function encodeMessage(value) {
  const json = JSON.stringify(value);
  if (typeof json !== 'string') {
    throw new TypeError('Expected a JSON value');
  }
  if (Buffer.byteLength(json, 'utf8') > MAX_LINE_BYTES) {
    throw new RangeError('Message exceeds the line limit');
  }
  return Buffer.from(json + '\n', 'utf8');
}

export async function* readMessages(readable) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const line = Buffer.allocUnsafe(MAX_LINE_BYTES);
  let length = 0;
  for await (const incoming of readable) {
    if (!(incoming instanceof Uint8Array)) {
      throw new TypeError('Expected byte chunks');
    }
    const chunk = Buffer.isBuffer(incoming)
      ? incoming
      : Buffer.from(incoming.buffer, incoming.byteOffset, incoming.byteLength);
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(0x0a, start);
      const end = newline === -1 ? chunk.length : newline;
      if (length + end - start > MAX_LINE_BYTES) {
        throw new RangeError('Message exceeds the line limit');
      }
      chunk.copy(line, length, start, end);
      length += end - start;
      if (newline === -1) break;
      let value;
      try {
        value = JSON.parse(decoder.decode(line.subarray(0, length)));
      } catch {
        throw new SyntaxError('Invalid UTF-8 JSON message');
      }
      length = 0;
      start = newline + 1;
      yield value;
    }
  }
  if (length !== 0) {
    throw new SyntaxError('Message ended before its newline');
  }
}
