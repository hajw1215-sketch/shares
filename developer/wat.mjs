// Compile bounded WAT source locally and fingerprint the exact signed payload.
import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import wabt from 'wabt';

export const MAX_SOURCE_BYTES = 8192;

export function sha256(input) {
  return createHash('sha256').update(input).digest('hex');
}

export async function readSmallText(path, maxBytes = MAX_SOURCE_BYTES) {
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('Expected a small regular file.');
    const bytes = Buffer.alloc(maxBytes + 1);
    let length = 0;
    while (length <= maxBytes) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length > maxBytes) throw new Error('File exceeds the byte limit.');
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
  } finally {
    await file.close();
  }
}

export async function compileWat(source) {
  if (typeof source !== 'string' || !source.trim() || Buffer.byteLength(source) > MAX_SOURCE_BYTES
      || source.includes('\0')) throw new Error('Expected a small UTF-8 WAT module.');
  const compiler = await wabt();
  let module;
  try {
    module = compiler.parseWat('kiosk.wat', source);
    module.resolveNames();
    module.validate();
    const bytes = module.toBinary({ canonicalize_lebs: true, write_debug_names: false }).buffer;
    const template = 'wasm-v1:' + Buffer.from(bytes).toString('base64');
    if (template.length > 4096) throw new Error('Release payload exceeds 4096 bytes.');
    return { template, digest: sha256(template), sourceSha256: sha256(source) };
  } finally {
    module?.destroy();
  }
}
