// Start the field agent on private pipes or on an explicitly selected network interface.
import { createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { FieldAgent } from './agent.mjs';
import { readMessages, encodeMessage, readVerificationKey } from '../shared/protocol.mjs';
import { listenForDevice } from '../shared/network.mjs';

async function main() {
  const mode = process.argv[2] ?? '--stdio';
  const flag = process.argv[3];
  const drill = flag === '--drill';
  if (process.argv.length > 4 || !['--stdio', '--lan', '--external'].includes(mode)
      || (flag !== undefined && (mode !== '--lan' || (!drill && flag !== '--allow-recovery')))) {
    throw new Error('Choose --stdio, --lan or --external.');
  }
  const verifyInput = mode === '--stdio'
    ? createPublicKey({ key: Buffer.from(process.env.SHARES_DEMO_VERIFY ?? '', 'base64'),
                       type: 'spki', format: 'der' })
    : readFileSync(process.env.SHARES_RELEASE_VERIFY_FILE);
  const publicKey = readVerificationKey(verifyInput);
  const device = new FieldAgent(publicKey, { allowRecovery: flag !== undefined, drill });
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
  let terminal;
  const stop = () => server.close();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await once(server, 'listening');
    console.error('Kiosk listener ready.');
    if (flag) console.error('Recovery enabled for a stopped signed kiosk worker.');
    if (drill) {
      console.error('TEST ONLY. Type drill here to stop the sample kiosk worker.');
      terminal = createInterface({ input: process.stdin });
      terminal.on('SIGINT', stop);
      terminal.on('line', line => {
        // No equivalent remote stop command. Only the on-site test operator can do this.
        if (line.trim() !== 'drill') return;
        if (device.healthy?.digest && device.child?.connected && device.child.kill()) {
          console.error('Worker stop requested. Check the developer dashboard.');
        } else console.error('No running quote worker.');
      });
    }
    await once(server, 'close');
  } finally {
    terminal?.close();
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await device.close();
  }
}

main().catch(() => {
  console.error('Field agent stopped. Check its configuration, input or network identity.');
  process.exitCode = 1;
});
