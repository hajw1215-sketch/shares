// Render legacy templates and execute standalone quote modules in a dedicated child.
import { randomInt } from 'node:crypto';
import { decodeQuoteApp, isQuoteApp } from '../shared/app.mjs';

const values = Object.freeze({ total: '12.50' });
const QUOTE_SECTIONS = new Set([0, 1, 3, 7, 10]);
const QUOTE_SIGNATURE = new WebAssembly.Module(Uint8Array.of(
  0, 97, 115, 109, 1, 0, 0, 0,
  1, 8, 1, 0x60, 3, 0x7f, 0x7f, 0x7f, 1, 0x7f,
  2, 15, 1, 5, 107, 105, 111, 115, 107, 5, 113, 117, 111, 116, 101, 0, 0,
));
let active = null;

function renderTemplate(template) {
  return template.replace(/\{\{\s*([^{}]+?)\s*\}\}|\{[^{}]*\}|[{}]/g, (token, field) => {
    if (field === undefined) {
      if (token.length === 1) throw new Error('Unmatched template braces');
      return token;
    }
    if (!Object.hasOwn(values, field)) throw new Error('Unknown field: ' + field);
    return values[field];
  });
}

// The engine validates the module itself. Check section boundaries here to reject
// imports, state, allocation and entry points before compiling any release code.
function checkQuoteSections(bytes) {
  let offset = 8;
  while (offset < bytes.length) {
    if (!QUOTE_SECTIONS.has(bytes[offset++])) {
      throw new Error('Wasm quote app contains a forbidden section');
    }
    let sectionLength = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = bytes[offset++];
      if (byte === undefined || shift === 28 && byte > 15) {
        throw new Error('Invalid wasm quote section length');
      }
      sectionLength += (byte & 127) * 2 ** shift;
      if (byte < 128) break;
    }
    offset += sectionLength;
    if (offset > bytes.length) throw new Error('Invalid wasm quote section length');
  }
}

function loadQuote(template) {
  const bytes = decodeQuoteApp(template);
  checkQuoteSections(bytes);
  const module = new WebAssembly.Module(bytes);
  const exports = WebAssembly.Module.exports(module);
  if (exports.length !== 1 || exports[0].name !== 'quote' || exports[0].kind !== 'function') {
    throw new Error('Expected one wasm quote function export');
  }
  const { quote } = new WebAssembly.Instance(module).exports;
  try {
    // Linking a Wasm function to another Wasm module checks its exact signature.
    new WebAssembly.Instance(QUOTE_SIGNATURE, { kiosk: { quote } });
  } catch {
    throw new Error('Expected wasm quote signature (i32,i32,i32)->i32');
  }
  return quote;
}

function checkQuote(quote, replay) {
  // Keep the varied cases distinct from the fixed small-quantity cases.
  const qty = randomInt(6, 101);
  const unitCents = randomInt(1, 10_001);
  const cases = [
    [2, 750, 250], // also used for the kiosk's displayed quote
    [1, 1250, 0],
    [3, 199, 0],
    [4, 123, 492],
    [2, 120, 350],
    [0, 850, 99],
    [5, 0, 0],
    [32767, 65537, 7],
    [qty, unitCents, randomInt(1, qty * unitCents + 1)],
    [qty, unitCents, qty * unitCents + randomInt(1, 500)],
  ];
  if (replay && !cases.some(input => input.every((value, index) => value === replay[index]))) {
    cases.push(replay);
  }
  return cases.map(([qty, unitCents, discountCents]) => {
    const expected = Math.max(0, qty * unitCents - discountCents);
    let actual;
    try {
      actual = quote(qty, unitCents, discountCents);
    } catch {
      actual = 'trap';
    }
    if (actual !== expected) {
      const error = new Error('Quote check failed: qty=' + qty + ' unitCents=' + unitCents
        + ' discountCents=' + discountCents + ' expected=' + expected + ' actual=' + actual);
      error.quoteInput = [qty, unitCents, discountCents];
      throw error;
    }
    return { qty, unitCents, discountCents, expected, actual };
  });
}

function activate({ revision, template, digest, replay }) {
  if (!isQuoteApp(template)) return { revision, rendered: renderTemplate(template) };
  const quote = loadQuote(template);
  const [sample] = checkQuote(quote, replay);
  return { revision, quote, digest, rendered: 'Total ' + (sample.actual / 100).toFixed(2) };
}

function status() {
  const state = { active: active?.revision ?? null, rendered: active?.rendered ?? null };
  if (active?.digest) state.digest = active.digest;
  return state;
}

process.on('message', (message) => {
  if (!message) return;
  let reply;
  try {
    switch (message.op) {
      case 'render':
        active = activate(message);
        reply = status();
        break;
      case 'status':
        reply = status();
        break;
      case 'test':
        if (!active?.quote) throw new Error('No active quote app');
        reply = { active: active.revision, digest: active.digest, checks: checkQuote(active.quote, message.replay) };
        break;
      default:
        return;
    }
    process.send?.({ id: message.id, ok: true, ...reply });
  } catch (error) {
    process.send?.({
      id: message.id, ok: false, message: String(error.message), quoteInput: error.quoteInput,
    });
  }
});
