import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import productsRouter, { prepareProductOrder } from '../routes/products.js';

test('product checkout validates the whole cart before inventory is changed', () => {
  const catalog = [
    { id: 'paper', name: 'Paper pack', price: 25, stock: 5, enabled: true },
    { id: 'pen', name: 'Pen', price: 10, stock: 2, enabled: true }
  ];

  const prepared = prepareProductOrder(catalog, [
    { id: 'paper', quantity: 2 },
    { id: 'paper', quantity: 1 },
    { id: 'pen', quantity: 1 }
  ]);
  assert.equal(prepared.totalAmount, 85);
  assert.deepEqual(prepared.inventoryUpdates, [
    { id: 'paper', stock: 2 },
    { id: 'pen', stock: 1 }
  ]);
  assert.equal(catalog[0].stock, 5);
  assert.equal(prepareProductOrder(catalog, [{ id: 'paper', quantity: 6 }]).error, 'Paper pack does not have enough stock.');
  assert.match(prepareProductOrder(catalog, [{ id: 'paper', quantity: 1 }, { id: 'missing', quantity: 1 }]).error, /no longer available/);
  assert.match(prepareProductOrder(catalog, [{ id: 'paper', quantity: 0.5 }]).error, /whole-number quantity/);
});

test('product administration rejects unauthenticated remote-style requests', async t => {
  const priorEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const app = express();
  app.use(express.json());
  app.use('/api/products', productsRouter);
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    process.env.NODE_ENV = priorEnvironment;
    await new Promise(resolve => server.close(resolve));
  });

  await new Promise(resolve => server.once('listening', resolve));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/products/admin?shop_id=shop_smart_print`);
  assert.equal(response.status, 401);
});
