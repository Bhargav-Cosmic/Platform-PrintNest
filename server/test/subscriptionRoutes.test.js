import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { createSubscriptionService } from '../services/subscriptions/subscriptionService.js';
import { createSubscriptionsRouter } from '../routes/subscriptions.js';

function createMemoryRepository() {
  const subscriptions = new Map();
  return {
    subscriptions,
    async getSubscription(shopId) {
      return subscriptions.get(shopId) || null;
    },
    async createSubscription(record) {
      if (subscriptions.has(record.shopId)) {
        const error = new Error('Already exists');
        error.code = 'SUBSCRIPTION_EXISTS';
        throw error;
      }
      subscriptions.set(record.shopId, record);
      return record;
    },
    async updateSubscriptionStatus() { return null; },
    async reserveQuota() { return { allowed: true }; },
    async commitQuotaReservation() { return { committed: true }; },
    async releaseQuotaReservation() { return { released: true }; }
  };
}

test('subscription status lazily provisions one exact trial for a legacy shop', async t => {
  const repository = createMemoryRepository();
  const startedAt = new Date(Date.now() - 10_000).toISOString();
  const service = createSubscriptionService({ repository });
  const shops = {
    async getById(shopId) {
      return {
        id: shopId,
        subscription_plan: 'Starter',
        subscription_status: 'trial',
        created_at: startedAt
      };
    }
  };
  const app = express();
  app.use('/api/subscriptions', createSubscriptionsRouter(service, shops));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));

  const url = `http://127.0.0.1:${server.address().port}/api/subscriptions/status?shop_id=shop_smart_print`;
  const firstResponse = await fetch(url);
  assert.equal(firstResponse.status, 200);
  const first = await firstResponse.json();
  assert.equal(first.data.subscription.trialStartedAt, startedAt);
  assert.equal(
    first.data.subscription.trialEndsAt,
    new Date(new Date(startedAt).getTime() + 72 * 60 * 60 * 1000).toISOString()
  );
  assert.equal(first.data.eligible, true);

  const secondResponse = await fetch(url);
  const second = await secondResponse.json();
  assert.equal(second.data.subscription.trialStartedAt, startedAt);
  assert.equal(repository.subscriptions.size, 1);
});
