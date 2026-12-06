import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createSubscriptionRepository } from '../services/subscriptions/subscriptionRepository.js';

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'printnest-subscriptions-'));
  const filePath = path.join(directory, 'subscriptions.json');
  return {
    filePath,
    repository: createSubscriptionRepository({ mode: 'local', filePath }),
    async close() {
      await rm(directory, { recursive: true, force: true });
    }
  };
}

function subscription(shopId, planName = 'Starter') {
  return {
    shopId,
    planName,
    status: 'TRIALING',
    trialStartedAt: '2026-11-30T06:00:00.000Z',
    trialEndsAt: '2026-12-03T06:00:00.000Z',
    createdAt: '2026-11-30T06:00:00.000Z',
    updatedAt: '2026-11-30T06:00:00.000Z'
  };
}

function reserveInput(overrides = {}) {
  return {
    shopId: 'shop-a',
    quotaType: 'orders',
    scopeKey: '2026-11',
    quantity: 1,
    idempotencyKey: 'batch-1',
    reservationId: 'reservation-1',
    limit: 3,
    eligible: true,
    status: 'TRIALING',
    now: '2026-11-30T06:00:00.000Z',
    ...overrides
  };
}

test('persists subscription reads and status updates across repository instances', async t => {
  const f = await fixture();
  t.after(f.close);
  const first = await f.repository.createSubscription(subscription('shop-a'));
  assert.deepEqual(first, subscription('shop-a'));

  const secondRepository = createSubscriptionRepository({ mode: 'local', filePath: f.filePath });
  assert.deepEqual(await secondRepository.getSubscription('shop-a'), first);
  assert.deepEqual(
    await secondRepository.updateSubscriptionStatus({
      shopId: 'shop-a', status: 'ACTIVE', updatedAt: '2026-12-01T06:00:00.000Z'
    }),
    { ...first, status: 'ACTIVE', updatedAt: '2026-12-01T06:00:00.000Z' }
  );
  assert.equal(JSON.parse(await readFile(f.filePath, 'utf8')).version, 1);
});

test('isolates subscriptions and quota usage by shop', async t => {
  const f = await fixture();
  t.after(f.close);
  await f.repository.createSubscription(subscription('shop-a'));
  await f.repository.createSubscription(subscription('shop-b'));

  assert.equal((await f.repository.reserveQuota(reserveInput())).allowed, true);
  const otherShop = await f.repository.reserveQuota(reserveInput({
    shopId: 'shop-b', reservationId: 'reservation-b', idempotencyKey: 'batch-b'
  }));
  assert.equal(otherShop.allowed, true);
  assert.equal((await f.repository.getSubscription('shop-c')), null);
});

test('rejects duplicate trial/subscription creation with the service error code', async t => {
  const f = await fixture();
  t.after(f.close);
  await f.repository.createSubscription(subscription('shop-a'));

  await assert.rejects(
    f.repository.createSubscription(subscription('shop-a', 'Growth')),
    error => error.code === 'SUBSCRIPTION_EXISTS'
  );
});

test('serializes concurrent quota reservations at the limit', async t => {
  const f = await fixture();
  t.after(f.close);
  await f.repository.createSubscription(subscription('shop-a'));

  const outcomes = await Promise.all([
    f.repository.reserveQuota(reserveInput({ quantity: 2, limit: 3 })),
    f.repository.reserveQuota(reserveInput({
      quantity: 2, limit: 3, reservationId: 'reservation-2', idempotencyKey: 'batch-2'
    }))
  ]);
  assert.equal(outcomes.filter(result => result.allowed).length, 1);
  assert.equal(outcomes.filter(result => result.reason === 'quota_exceeded').length, 1);
});

test('checks idempotency before eligibility and rejects changed parameters', async t => {
  const f = await fixture();
  t.after(f.close);
  await f.repository.createSubscription(subscription('shop-a'));
  const initial = await f.repository.reserveQuota(reserveInput({ quantity: 2 }));

  const replay = await f.repository.reserveQuota(reserveInput({
    quantity: 2, eligible: false, status: 'SUSPENDED', reservationId: 'ignored-id'
  }));
  assert.equal(replay.alreadyReserved, true);
  assert.equal(replay.reservationId, initial.reservationId);
  assert.deepEqual(
    await f.repository.reserveQuota(reserveInput({ quantity: 1 })),
    { allowed: false, reason: 'idempotency_conflict' }
  );
});

test('records print-page usage monthly with an unlimited null limit', async t => {
  const f = await fixture();
  t.after(f.close);
  await f.repository.createSubscription(subscription('shop-a'));

  const first = await f.repository.reserveQuota(reserveInput({
    quotaType: 'print_pages',
    scopeKey: '2026-11',
    quantity: 800000,
    limit: null
  }));
  const second = await f.repository.reserveQuota(reserveInput({
    quotaType: 'print_pages',
    scopeKey: '2026-11',
    quantity: 900000,
    limit: null,
    reservationId: 'pages-2',
    idempotencyKey: 'pages-batch-2'
  }));

  assert.equal(first.allowed, true);
  assert.equal(first.limit, null);
  assert.equal(second.allowed, true);
  assert.equal(second.used, 1700000);
  const replay = await f.repository.reserveQuota(reserveInput({
    quotaType: 'print_pages',
    scopeKey: '2026-11',
    quantity: 800000,
    limit: null
  }));
  assert.equal(replay.alreadyReserved, true);
  assert.equal(replay.reservationId, first.reservationId);
});

test('commits idempotently and releases only outstanding reservations', async t => {
  const f = await fixture();
  t.after(f.close);
  await f.repository.createSubscription(subscription('shop-a'));
  const one = await f.repository.reserveQuota(reserveInput());
  const two = await f.repository.reserveQuota(reserveInput({
    reservationId: 'reservation-2', idempotencyKey: 'batch-2'
  }));

  assert.deepEqual(await f.repository.commitQuotaReservation({
    shopId: 'shop-a', reservationId: one.reservationId, now: '2026-11-30T07:00:00.000Z'
  }), { committed: true, alreadyCommitted: false });
  assert.deepEqual(await f.repository.commitQuotaReservation({
    shopId: 'shop-a', reservationId: one.reservationId, now: '2026-11-30T07:00:00.000Z'
  }), { committed: true, alreadyCommitted: true });
  assert.deepEqual(await f.repository.releaseQuotaReservation({
    shopId: 'shop-a', reservationId: one.reservationId, now: '2026-11-30T07:00:00.000Z'
  }), { released: false });
  assert.deepEqual(await f.repository.releaseQuotaReservation({
    shopId: 'shop-a', reservationId: two.reservationId, now: '2026-11-30T07:00:00.000Z'
  }), { released: true });
  assert.deepEqual(await f.repository.releaseQuotaReservation({
    shopId: 'shop-a', reservationId: two.reservationId, now: '2026-11-30T07:00:00.000Z'
  }), { released: false });
  assert.deepEqual(
    await f.repository.reserveQuota(reserveInput({
      reservationId: 'reservation-2-retry', idempotencyKey: 'batch-2'
    })),
    { allowed: false, reason: 'reservation_released' }
  );

  const remaining = await f.repository.reserveQuota(reserveInput({
    reservationId: 'reservation-3', idempotencyKey: 'batch-3', quantity: 2, limit: 3
  }));
  assert.equal(remaining.allowed, true);
  assert.equal(remaining.used, 3);
});

test('refuses PostgreSQL mode without a pool or Supabase client', () => {
  assert.throws(
    () => createSubscriptionRepository({ mode: 'postgres', client: { from() {} } }),
    /PostgreSQL pool or configured Supabase client/
  );
});

test('uses Supabase RPCs for atomic quota reserve, commit, and release', async () => {
  const calls = [];
  const supabase = {
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === 'reserve_subscription_quota') {
        return { data: { allowed: true, reservationId: args.p_reservation_id, limit: args.p_limit }, error: null };
      }
      if (name === 'commit_subscription_quota') {
        return { data: { committed: true, alreadyCommitted: false }, error: null };
      }
      return { data: { released: true }, error: null };
    }
  };
  const repository = createSubscriptionRepository({ mode: 'supabase', supabase });
  const input = reserveInput({ quotaType: 'print_pages', limit: null });
  assert.deepEqual(await repository.reserveQuota(input), {
    allowed: true, reservationId: input.reservationId, limit: null
  });
  assert.deepEqual(await repository.commitQuotaReservation({
    shopId: input.shopId, reservationId: input.reservationId, now: input.now
  }), { committed: true, alreadyCommitted: false });
  assert.deepEqual(await repository.releaseQuotaReservation({
    shopId: input.shopId, reservationId: input.reservationId, now: input.now
  }), { released: true });
  assert.deepEqual(calls.map(call => call.name), [
    'reserve_subscription_quota', 'commit_subscription_quota', 'release_subscription_quota'
  ]);
  assert.equal(calls[0].args.p_quota_type, 'print_pages');
  assert.equal(calls[0].args.p_limit, null);
});

test('uses PostgreSQL transactions to reserve unlimited print-page usage', async () => {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (sql.includes('SELECT id, shop_id, quota_type')) return { rows: [] };
      if (sql.includes('SELECT COALESCE(SUM(quantity)')) return { rows: [{ used: '0' }] };
      if (sql.includes('INSERT INTO subscription_usage')) {
        return {
          rows: [{
            shop_id: values[1],
            quota_type: values[2],
            scope_key: values[3],
            idempotency_key: values[4],
            reference_id: values[5],
            quantity: values[6],
            status: 'reserved'
          }]
        };
      }
      return { rows: [] };
    },
    release() {}
  };
  const repository = createSubscriptionRepository({
    mode: 'postgres',
    pool: { async connect() { return client; } }
  });

  const result = await repository.reserveQuota(reserveInput({
    quotaType: 'print_pages',
    scopeKey: '2026-11',
    quantity: 800000,
    limit: null
  }));
  assert.equal(result.allowed, true);
  assert.equal(result.used, 800000);
  assert.equal(result.limit, null);
  assert.ok(statements.some(({ sql }) => sql === 'BEGIN'));
  assert.ok(statements.some(({ sql }) => sql === 'COMMIT'));
  assert.ok(statements.some(({ sql, values }) =>
    sql.includes('INSERT INTO subscription_usage') && values[2] === 'print_pages'
  ));
});
