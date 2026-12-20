// Connect one developer request to one kiosk over mutually authenticated TLS.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BlockList, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { connect, createServer } from 'node:tls';
import { encodeMessage, readMessages } from './protocol.mjs';

function setting(env, name) {
  const value = env[name];
  if (!value) throw new Error(`Missing setting: ${name}`);
  return value;
}

function portNumber(env) {
  const value = setting(env, 'SHARES_PORT');
  const port = Number(value);
  if (!/^\d+$/u.test(value) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Choose a valid TCP port.');
  }
  return port;
}

function identity(env) {
  return {
    ca: readFileSync(setting(env, 'SHARES_CA_FILE')),
    cert: readFileSync(setting(env, 'SHARES_CERT_FILE')),
    key: readFileSync(setting(env, 'SHARES_KEY_FILE')),
    minVersion: 'TLSv1.3',
    rejectUnauthorized: true,
  };
}

export function localPeers(address, interfaces = networkInterfaces()) {
  const selected = Object.values(interfaces).flat().find(item =>
    item && item.family === 'IPv4' && item.address === address && item.cidr);
  if (!selected || !isIPv4(address)) throw new Error('Choose a local IPv4 interface.');
  const [first, second] = address.split('.').map(Number);
  const privateInterface = first === 10 || first === 127 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) || (first === 169 && second === 254);
  const prefix = Number(selected.cidr.split('/')[1]);
  if (!privateInterface || !Number.isInteger(prefix) || prefix < 1 || prefix > 32) {
    throw new Error('LAN mode requires a private, link-local or loopback subnet.');
  }
  const peers = new BlockList();
  peers.addSubnet(address, prefix, 'ipv4');
  return peer => isIPv4(peer) && peers.check(peer, 'ipv4');
}

export function privateAddress(value) {
  if (!isIPv4(value)) return false;
  const [a,b] = value.split('.').map(Number);
  return a===10 || a===127 || (a===172 && b>=16 && b<=31) || (a===192 && b===168)
    || (a===100 && b>=64 && b<=127) || (a===169 && b===254);
}

function leafMatches(socket,pin) {
  const raw = socket.getPeerCertificate().raw;
  return raw && createHash('sha256').update(raw).digest('hex')===pin;
}

export function listenForDevice(mode, device, env = process.env) {
  if (mode !== '--lan' && mode !== '--external') throw new Error('Choose a network mode.');
  const address = setting(env, 'SHARES_BIND_ADDRESS');
  if (!Object.values(networkInterfaces()).flat().some(item => item?.address === address)) {
    throw new Error('Bind to a specific address assigned to this device.');
  }
  const remote = mode==='--external';
  const center = env.SHARES_CENTER_ADDRESS;
  const pin = env.SHARES_CENTER_FINGERPRINT;
  if (remote && (!privateAddress(address) || !privateAddress(center) || !/^[a-f0-9]{64}$/.test(pin)))
    throw Error('External mode requires a private routed pair and a pinned management PC.');
  if (!remote && (center || pin)) throw Error('Use --external for a routed pair.');
  const accept = remote ? peer=>peer===center : localPeers(address);
  const server = createServer({ ...identity(env), requestCert: true, handshakeTimeout: 5000 },
    async socket => {
      socket.on('error', () => socket.destroy());
      if (!socket.authorized || !accept(socket.remoteAddress) || (remote && !leafMatches(socket,pin))) return socket.destroy();
      socket.setTimeout(8000, () => socket.destroy());
      try {
        const input = socket.iterator({ destroyOnReturn: false });
        for await (const request of readMessages(input)) {
          const reply = await device.handle(request);
          socket.end(encodeMessage(reply));
          return;
        }
        socket.end();
      } catch {
        socket.destroy();
      }
    });
  server.maxConnections = 12;
  server.listen(portNumber(env), address);
  return server;
}

export async function callDevice(request, env = process.env) {
  const host = setting(env, 'SHARES_PEER');
  const fingerprint = env.SHARES_DEVICE_FINGERPRINT;
  if (fingerprint !== undefined &&
      (typeof fingerprint !== 'string' || fingerprint.length !== 64 || /[^0-9a-f]/u.test(fingerprint))) {
    throw new Error('Expected a lowercase SHA-256 device fingerprint.');
  }
  const localAddress = env.SHARES_CENTER_ADDRESS;
  if (localAddress && (!privateAddress(localAddress) || !privateAddress(host) || !fingerprint))
    throw Error('Invalid routed pair.');
  const socket = connect({ ...identity(env), localAddress, host, port: portNumber(env), servername:
    isIPv4(host) || host.includes(':') ? undefined : host });
  socket.setTimeout(8000, () => socket.destroy(new Error('Device timed out.')));
  try {
    await new Promise((resolve, reject) => {
      socket.once('secureConnect', resolve);
      socket.once('error', reject);
    });
    if (!socket.authorized) throw new Error('Device TLS identity is unauthorized.');
    if (fingerprint !== undefined) {
      const leaf = socket.getPeerCertificate().raw;
      if (!leaf || createHash('sha256').update(leaf).digest('hex') !== fingerprint) {
        throw new Error('Device TLS fingerprint does not match.');
      }
    }
    socket.write(encodeMessage(request));
    for await (const response of readMessages(socket)) return response;
    throw new Error('Device closed without a response.');
  } finally {
    socket.destroy();
  }
}
