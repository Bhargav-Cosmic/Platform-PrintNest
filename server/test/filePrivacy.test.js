import test from 'node:test';
import assert from 'node:assert/strict';
import { publicOrder, customerOrder } from '../data/store.js';

test('publicOrder and customerOrder never leak raw file_privacy.pin', () => {
  const order = {
    id: 'ORD-PRIV-1',
    tracking_token: 'secret_track_token',
    status: 'queued',
    summary: {
      tracking_token: 'secret_track_token',
      file_privacy: {
        pin: '4821',
        unlocked_until: null,
        last_unlocked_by: null
      }
    },
    files: [{ original_name: 'secret.pdf', page_count: 2, size_kb: 100 }]
  };

  const pub = publicOrder(order);
  const cust = customerOrder(order);

  assert.equal(pub.file_access_unlocked, false);
  assert.equal(pub.summary?.file_privacy?.pin, undefined);
  assert.equal(cust.summary?.file_privacy?.pin, undefined);
  assert.equal(JSON.stringify(pub).includes('4821'), false);
  assert.equal(JSON.stringify(cust).includes('4821'), false);
});

test('publicOrder marks file_access_unlocked=true when unlocked_until is in the future', () => {
  const future = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const order = {
    id: 'ORD-PRIV-2',
    status: 'completed',
    summary: {
      file_privacy: {
        pin: '9912',
        unlocked_until: future
      }
    },
    files: []
  };

  const pub = publicOrder(order);
  assert.equal(pub.file_access_unlocked, true);
  assert.equal(pub.file_access_unlocked_until, future);
  assert.equal(pub.summary?.file_privacy?.pin, undefined);
});
