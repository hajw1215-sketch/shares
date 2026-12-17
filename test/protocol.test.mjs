// Verify release integrity and bounded JSON framing with ephemeral test data.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { Readable } from 'node:stream';
import test from 'node:test';
import { encodeMessage, readMessages, readVerificationKey, signRelease, verifyRelease } from '../shared/protocol.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const revision = 'draft-1';
const template = 'Review ready ✓';

async function decoded(...chunks) {
  const values = [];
  for await (const value of readMessages(Readable.from(chunks))) {
    values.push(value);
  }
  return values;
}

test('signs and verifies the same UTF-8 template with keys supplied in either format', () => {
  const packet = signRelease(revision, template, privateKey);
  assert.deepEqual(Object.keys(packet), ['revision', 'template', 'digest', 'signature']);
  assert.equal(packet.digest, createHash('sha256').update(template, 'utf8').digest('hex'));
  assert.deepEqual(verifyRelease(packet, publicKey), { revision, template });
  const privatePem = Buffer.from(privateKey.export({ format: 'pem', type: 'pkcs8' }));
  const publicPem = Buffer.from(publicKey.export({ format: 'pem', type: 'spki' }));
  assert.deepEqual(verifyRelease(signRelease(revision, template, privatePem), publicPem), { revision, template });
  assert.throws(() => verifyRelease(packet, privatePem), /release key/);
});

test('rejects changes to any signed data or to the exact packet fields', () => {
  const packet = signRelease(revision, template, privateKey);
  assert.throws(() => verifyRelease({ ...packet, template: 'Review deferred' }, publicKey), /digest/);
  assert.throws(() => verifyRelease({ ...packet, revision: 'draft-2' }, publicKey), /signature/);
  const replacement = 'Review deferred';
  const digest = createHash('sha256').update(replacement).digest('hex');
  assert.throws(() => verifyRelease({ ...packet, template: replacement, digest }, publicKey), /signature/);
  const signature = Buffer.from(packet.signature, 'base64');
  signature[0] ^= 1;
  assert.throws(() => verifyRelease({ ...packet, signature: signature.toString('base64') }, publicKey), /signature/);
  assert.throws(() => verifyRelease({ ...packet, signature: packet.signature.replace(/=$/, ' ') }, publicKey), /encoding/);
  assert.throws(() => verifyRelease({ ...packet, extra: false }, publicKey), /packet fields/);
  assert.throws(() => verifyRelease({ revision, template }, publicKey), /packet fields/);
});

test('rejects invalid key types and out-of-bounds release text', () => {
  const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey;
  const packet = signRelease(revision, template, privateKey);
  assert.throws(() => verifyRelease(packet, otherKey), /signature/);
  assert.throws(() => verifyRelease(packet, Buffer.alloc(0)), /release key/);
  assert.throws(() => signRelease(revision, template, publicKey), /release key/);
  assert.throws(() => signRelease('draft\n', template, privateKey), /revision/);
  assert.throws(() => signRelease('x'.repeat(65), template, privateKey), /revision/);
  assert.throws(() => signRelease(revision, '', privateKey), /template/);
  assert.throws(() => signRelease(revision, 'line one\nline two', privateKey), /template/);
  assert.throws(() => signRelease(revision, '✓'.repeat(1366), privateKey), /template/);
});

test('decodes several frames when a multibyte character and newlines span chunks', async () => {
  const value = { revision, template };
  const bytes = Buffer.concat([encodeMessage(value), encodeMessage(null), encodeMessage(['left\nright'])]);
  const split = bytes.indexOf(Buffer.from('✓')) + 1;
  const chunkA = bytes.subarray(0, split);
  const chunkB = new Uint8Array(bytes.subarray(split, split + 3));
  const chunkC = bytes.subarray(split + 3);
  assert.equal(bytes.at(-1), 0x0a);
  assert.deepEqual(await decoded(chunkA, chunkB, chunkC), [value, null, ['left\nright']]);
});

test('enforces line byte limits while accepting a line exactly at the boundary', async () => {
  const max = 'x'.repeat(32 * 1024 - 2);
  const atLimit = encodeMessage(max);
  assert.deepEqual(await decoded(atLimit.subarray(0, 8192), atLimit.subarray(8192)), [max]);
  assert.throws(() => encodeMessage(max + 'x'), /line limit/);
  assert.throws(() => encodeMessage(undefined), /JSON value/);
  const tooLong = Buffer.alloc(32 * 1024, 0x20);
  await assert.rejects(decoded(tooLong, Buffer.from(' \n')), /line limit/);
});

test('rejects malformed UTF-8, invalid JSON, non-byte chunks, and incomplete lines', async () => {
  const invalidUtf8 = Buffer.from([0x22, 0xc3, 0x28, 0x22, 0x0a]);
  await assert.rejects(decoded(invalidUtf8), /Invalid UTF-8 JSON/);
  await assert.rejects(decoded(Buffer.from('{\n')), /Invalid UTF-8 JSON/);
  await assert.rejects(decoded(Buffer.from('\n')), /Invalid UTF-8 JSON/);
  await assert.rejects(decoded('null\n'), /byte chunks/);
  await assert.rejects(decoded(encodeMessage(null).subarray(0, -1)), /before its newline/);
  assert.deepEqual(await decoded(), []);
});

test('validates the verification key before bootstrapping a field listener', () => {
  const privatePem = Buffer.from(privateKey.export({ format: 'pem', type: 'pkcs8' }));
  const publicPem = Buffer.from(publicKey.export({ format: 'pem', type: 'spki' }));
  const legacyPublicPem = Buffer.from(publicKey.export({ format: 'pem', type: 'pkcs1' }));
  assert.equal(readVerificationKey(publicPem).type, 'public');
  assert.equal(readVerificationKey(legacyPublicPem).type, 'public');
  assert.throws(() => readVerificationKey(privatePem), /Invalid release key/);
  assert.throws(() => readVerificationKey(Buffer.concat([publicPem, privatePem])), /Invalid release key/);
  assert.throws(() => readVerificationKey(privateKey), /Expected an RSA release key/);
});

test('signs canonical wasm payloads and rejects alternate encodings or oversized strings', () => {
  const typeHeader = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
  const executable = 'wasm-v1:' + typeHeader.toString('base64');
  const packet = signRelease(revision, executable, privateKey);
  assert.deepEqual(verifyRelease(packet, publicKey), { revision, template: executable });
  const alternate = executable.slice(0, -2) + 'B=';
  assert.deepEqual(Buffer.from(alternate.slice(8), 'base64'), typeHeader);
  for (const invalid of [executable.slice(0, -1), alternate, executable.replace('A', '-'), 'wasm-v1:']) {
    assert.throws(() => signRelease(revision, invalid, privateKey), /payload encoding/);
    assert.throws(() => verifyRelease({ ...packet, template: invalid }, publicKey), /payload encoding/);
  }
  const oversized = 'wasm-v1:' + Buffer.alloc(3067).toString('base64');
  assert.throws(() => signRelease(revision, oversized, privateKey), /template/);
});
