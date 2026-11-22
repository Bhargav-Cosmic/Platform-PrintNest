import test from 'node:test';
import assert from 'node:assert/strict';
import { requirePlatformAdmin } from '../middleware/platformAdmin.js';

function invoke(token) {
  const req = { get: () => token ? `Bearer ${token}` : '' };
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  let proceeded = false;
  requirePlatformAdmin(req, res, () => { proceeded = true; });
  return { ...res, proceeded };
}

test('platform console requires a configured token and rejects mismatches', () => {
  const previous = process.env.SUPER_ADMIN_TOKEN;
  try {
    delete process.env.SUPER_ADMIN_TOKEN;
    assert.equal(invoke('').statusCode, 503);
    process.env.SUPER_ADMIN_TOKEN = 'correct-token';
    assert.equal(invoke('incorrect').statusCode, 401);
    assert.equal(invoke('correct-token').proceeded, true);
  } finally {
    if (previous === undefined) delete process.env.SUPER_ADMIN_TOKEN;
    else process.env.SUPER_ADMIN_TOKEN = previous;
  }
});
