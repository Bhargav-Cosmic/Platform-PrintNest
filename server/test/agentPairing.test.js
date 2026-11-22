import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentPairingStore } from '../services/agentPairing.js';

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
