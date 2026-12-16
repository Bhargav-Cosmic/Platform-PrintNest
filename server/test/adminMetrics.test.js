import test from 'node:test';
import assert from 'node:assert/strict';
import { collectCounterPayment, summarizeShopOrders } from '../routes/admin.js';

test('shop metrics separate settled revenue from counter payments due', () => {
  const now = new Date('2025-03-10T12:00:00.000Z');
  const orders = [
    {
      created_at: '2025-03-10T08:00:00.000Z',
      status: 'completed',
      payment: { status: 'paid' },
      pricing_breakdown: { total_amount: 80 },
      files: [{ page_count: 10 }],
      print_config: { copies: 2 }
    },
    {
      created_at: '2025-03-10T09:00:00.000Z',
      status: 'queued',
      payment: { status: 'pay_at_counter' },
      pricing_breakdown: { total_amount: 35 },
      files: [{ pages: 5 }],
      print_config: { copies: 1 }
    },
    {
      created_at: '2025-03-09T09:00:00.000Z',
      status: 'printing',
      payment: { status: 'pay_at_counter' },
      pricing_breakdown: { total_amount: 20 },
      files: []
    }
  ];

  assert.deepEqual(summarizeShopOrders(orders, now), {
    today_revenue: 80,
    today_online_revenue: 80,
    today_online_orders_count: 1,
    today_counter_cash_collected: 0,
    today_counter_cash_collected_count: 0,
    today_combined_income: 80,
    today_counter_due: 35,
    today_counter_due_count: 1,
    today_orders_count: 2,
    active_queue_count: 2,
    total_lifetime_orders: 3,
    completed_orders_count: 1,
    processing_orders_count: 1,
    failed_orders_count: 0,
    uploaded_pages_today: 25,
    counter_due_amount: 55,
    counter_due_count: 2
  });
});

test('counter collection only accepts due orders and is idempotent', () => {
  const dueOrder = {
    id: 'ORD-CASH-1',
    payment: { method: 'cash', status: 'pay_at_counter' }
  };
  const collected = collectCounterPayment(dueOrder, 'user-1', '2025-03-10T12:00:00.000Z');

  assert.equal(collected.order.payment.status, 'paid');
  assert.equal(collected.order.payment.collected_by, 'user-1');
  assert.equal(collected.order.payment.collected_at, '2025-03-10T12:00:00.000Z');
  assert.equal(dueOrder.payment.status, 'pay_at_counter');
  assert.equal(collectCounterPayment(collected.order, 'user-2').alreadyCollected, true);
  assert.match(collectCounterPayment({ payment: { status: 'pending' } }, 'user-1').error, /pay at counter/);
});
