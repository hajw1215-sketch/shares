// Define the signed transport format for a standalone kiosk quote module.
export const MAX_RELEASE_BYTES = 4096;
export const QUOTE_APP_PREFIX = 'wasm-v1:';

export function isQuoteApp(template) {
  return template.startsWith(QUOTE_APP_PREFIX);
}

export function decodeQuoteApp(template) {
  if (!isQuoteApp(template)) throw new TypeError('Expected a wasm-v1 release');
  const encoded = template.slice(QUOTE_APP_PREFIX.length);
  if (!encoded || template.length > MAX_RELEASE_BYTES || !/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded)) {
    throw new TypeError('Invalid wasm-v1 payload encoding');
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.toString('base64') !== encoded) throw new TypeError('Invalid wasm-v1 payload encoding');
  return bytes;
}
