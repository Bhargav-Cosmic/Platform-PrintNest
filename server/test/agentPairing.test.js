import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentPairingStore } from '../services/agentPairing.js';
import { resolvePublicServerUrl } from '../services/publicUrl.js';

test('pairing code is six digits, one use, and replacing a code invalidates the old one', () => {
  const pairing = createAgentPairingStore();
  const first = pairing.create('shop-a');
  assert.match(first.code, /^\d{6}$/);
  const second = pairing.create('shop-a');
  assert.equal(pairing.consume(first.code), null);
  assert.equal(pairing.consume(second.code), 'shop-a');
  assert.equal(pairing.consume(second.code), null);
});

test('pairing code expires before exchange', () => {
  let now = 1_000;
  const pairing = createAgentPairingStore({ now: () => now, ttlMs: 500 });
  const { code } = pairing.create('shop-b');
  now += 501;
  assert.equal(pairing.consume(code), null);
});

test('resolvePublicServerUrl never outputs localhost in production and supports local dev cleanly', () => {
  const mockLocalReq = { protocol: 'http', get: (h) => (h.toLowerCase() === 'host' ? 'localhost:5000' : '') };
  const prodUrlWithLocalHeader = resolvePublicServerUrl(mockLocalReq, {
    NODE_ENV: 'production',
    PUBLIC_APP_URL: 'https://printnest-gc3z.onrender.com'
  });
  assert.equal(prodUrlWithLocalHeader, 'https://printnest-gc3z.onrender.com');

  const prodNeverLocal = resolvePublicServerUrl(mockLocalReq, {
    NODE_ENV: 'production',
    PUBLIC_APP_URL: 'http://localhost:5173'
  });
  assert.equal(prodNeverLocal.includes('localhost'), false);
  assert.equal(prodNeverLocal, 'https://printnest-gc3z.onrender.com');

  const devUrl = resolvePublicServerUrl(mockLocalReq, {
    NODE_ENV: 'development',
    PORT: '5000'
  });
  assert.equal(devUrl, 'http://localhost:5000');
});
