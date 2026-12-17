// Start the field agent on private pipes or on an explicitly selected network interface.
import { createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { FieldAgent } from './agent.mjs';
import { readMessages, encodeMessage, readVerificationKey } from '../shared/protocol.mjs';
import { listenForDevice } from '../shared/network.mjs';

async function main() {
  const mode = process.argv[2] ?? '--stdio';
  if (process.argv.length > 3 || !['--stdio', '--lan', '--external'].includes(mode)) {
    throw new Error('Choose --stdio, --lan or --external.');
  }
  const verifyInput = mode === '--stdio'
    ? createPublicKey({ key: Buffer.from(process.env.SHARES_DEMO_VERIFY ?? '', 'base64'),
                       type: 'spki', format: 'der' })
    : readFileSync(process.env.SHARES_RELEASE_VERIFY_FILE);
  const publicKey = readVerificationKey(verifyInput);
  const device = new FieldAgent(publicKey);
  if (mode === '--stdio') {
    try {
      for await (const request of readMessages(process.stdin)) {
        const response = await device.handle(request);
        if (!process.stdout.write(encodeMessage(response))) await once(process.stdout, 'drain');
      }
    } finally {
      await device.close();
    }
    return;
  }
  const server = listenForDevice(mode, device);
  const stop = () => server.close();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await once(server, 'listening');
    console.error('Kiosk listener ready.');
    await once(server, 'close');
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await device.close();
  }
}

main().catch(() => {
  console.error('Field agent stopped. Check its configuration, input or network identity.');
  process.exitCode = 1;
});
