// Check interface restrictions and require explicit settings before a listener can start.
import assert from 'node:assert/strict';
import { networkInterfaces } from 'node:os';
import test from 'node:test';
import { listenForDevice, localPeers } from '../shared/network.mjs';

test('LAN peers must fall inside the selected interface subnet', () => {
  const loopback = Object.values(networkInterfaces()).flat().find(item =>
    item?.internal && item.family === 'IPv4' && item.cidr);
  assert.ok(loopback, 'The test needs a local IPv4 loopback interface.');
  const allow = localPeers(loopback.address);
  assert.ok(allow(loopback.address));
  const octets = loopback.address.split('.').map(Number);
  octets[0] ^= 255;
  assert.equal(allow(octets.join('.')), false);
  assert.throws(() => localPeers(loopback.address, {}));
});

test('a network listener requires both an explicit mode and a configured interface', () => {
  assert.throws(() => listenForDevice(undefined, {}, {}), /mode/);
  assert.throws(() => listenForDevice('--external', {}, {}), /SHARES_BIND_ADDRESS/);
  assert.throws(() => listenForDevice('--lan', {}, { SHARES_BIND_ADDRESS: '' }));
});
