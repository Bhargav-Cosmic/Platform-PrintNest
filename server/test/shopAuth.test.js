import test from 'node:test';
import assert from 'node:assert/strict';
import { isLocalDemoRequest } from '../routes/auth.js';

test('seeded demo admin bypass is limited to loopback outside production', () => {
  const previous = process.env.NODE_ENV;
  delete process.env.NODE_ENV;
  assert.equal(isLocalDemoRequest({ ip: '127.0.0.1' }), true);
  assert.equal(isLocalDemoRequest({ ip: '::1' }), true);
  assert.equal(isLocalDemoRequest({ ip: '192.168.1.20' }), false);
  process.env.NODE_ENV = 'production';
  assert.equal(isLocalDemoRequest({ ip: '127.0.0.1' }), false);
  if (previous === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previous;
});
