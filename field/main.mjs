import { openScreen } from './screen.mjs'
import { trayStop } from '../shared/tray.mjs'
import { watchPrograms } from './programs.mjs';
// Start the field agent on private pipes or on an explicitly selected network interface.
import { join,resolve,dirname } from 'node:path';
import { createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { FieldAgent } from './agent.mjs';
import { readMessages, encodeMessage, readVerificationKey } from '../shared/protocol.mjs';
import { listenForDevice } from '../shared/network.mjs';

async function main() {
  const mode = process.argv[2] ?? '--stdio';
  const flags = process.argv.slice(3);
  const sharing=flags.includes('--screen');
  if (sharing && mode!=='--external') throw Error('Choose a routed pair for screen requests.');
  const drill = flags.includes('--drill');
  const autoRecover = flags.includes('--auto-recover');
  const allowRecovery = drill || flags.includes('--allow-recovery');
  if (!['--stdio', '--lan', '--external'].includes(mode) || (flags.length && mode === '--stdio') || (drill && mode !== '--lan')
      || new Set(flags).size !== flags.length || (drill && flags.includes('--allow-recovery'))
      || flags.some(flag => !['--auto-recover','--allow-recovery','--drill','--screen'].includes(flag))) {
    throw new Error('Choose --stdio, --lan or --external.');
  }
  const verifyInput = mode === '--stdio'
    ? createPublicKey({ key: Buffer.from(process.env.SHARES_DEMO_VERIFY ?? '', 'base64'),
                       type: 'spki', format: 'der' })
    : readFileSync(process.env.SHARES_RELEASE_VERIFY_FILE);
  const publicKey = readVerificationKey(verifyInput);
  const stateFile = mode==='--stdio' ? undefined :
    join(dirname(resolve(process.env.SHARES_RELEASE_VERIFY_FILE)),'shares-state.json');
  const device = new FieldAgent(publicKey, { stateFile,allowRecovery, drill, autoRecover });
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
  const programs=await watchPrograms(join(dirname(stateFile),'shares-programs.json'));
  let ready=false,screen;
  const server = listenForDevice(mode, {async handle(request) {
    if (!ready) throw Error('Starting');
    if (request.op==='screen') return screen?screen.remote(request):{state:'absent'};
    const result=await device.handle(request);
    if (request.op==='status' && request.dashboard===true && screen?.ready()) result.screenReady=true;
    const rows=programs.snapshot();
    return request.op==='status' && request.dashboard===true && rows.length ? {...result,programs:rows} : result;
  }});
  let terminal;
  const stop = () => server.close();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  trayStop(stop)
  try {
    await once(server, 'listening');
    await device.boot();
    if (sharing) {
      screen=await openScreen(process.env);
      console.error('Local approval: '+screen.url);
    }
    ready=true;
    console.error('Kiosk listener ready.');
    if (autoRecover) console.error('Automatic recovery enabled. One attempt after 3 s. Repeated stops within 60 s require review.');
    if (allowRecovery) console.error('Recovery enabled for a stopped signed kiosk worker.');
    if (drill) {
      console.error('TEST ONLY. Type drill here to stop the sample kiosk worker.');
      terminal = createInterface({ input: process.stdin });
      terminal.on('SIGINT', stop);
      terminal.on('line', line => {
        // No equivalent remote stop command. Only the on-site test operator can do this.
        if (line.trim() !== 'drill') return;
        if (device.stopForDrill()) {
          console.error('Worker stop requested. Check the developer dashboard.');
        } else console.error('No running quote worker.');
      });
    }
    await once(server, 'close');
  } finally {
    if (server.listening) server.close();
    screen?.close();
    terminal?.close();
    await programs.close();
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await device.close();
  }
}

main().catch(() => {
  console.error('Field agent stopped. Check its configuration, input or network identity.');
  process.exitCode = 1;
});
