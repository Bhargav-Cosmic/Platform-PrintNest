import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureOrderShopPersisted } from '../services/orderPersistence.js';

test('order persistence accepts an existing PostgreSQL shop row', async () => {
  let createCalls = 0;
  await ensureOrderShopPersisted(
    { shop_id: 'shop-a' },
    {
      mode: 'postgres',
      shops: {
        getById: async () => ({ id: 'shop-a' }),
        create: async () => { createCalls += 1; }
      }
    }
  );
  assert.equal(createCalls, 0);
});

test('order persistence creates a missing PostgreSQL shop from the trusted shop registry', async () => {
  const saved = [];
  await ensureOrderShopPersisted(
    { shop_id: 'shop-a' },
    {
      mode: 'supabase',
      shops: {
        getById: async () => null,
        create: async (shop) => { saved.push(shop); }
      },
      shopStore: {
        getShopById: (id) => id === 'shop-a' ? { id, name: 'Shop A' } : null
      }
    }
  );
  assert.deepEqual(saved, [{ id: 'shop-a', name: 'Shop A' }]);
});

test('order persistence reports an unregistered shop instead of hiding a foreign-key failure', async () => {
  await assert.rejects(
    ensureOrderShopPersisted(
      { shop_id: 'missing-shop' },
      {
        mode: 'postgres',
        shops: { getById: async () => null, create: async () => assert.fail('must not create an unknown shop') },
        shopStore: { getShopById: () => null }
      }
    ),
    /shop "missing-shop" is missing from the shop registry/
  );
});
