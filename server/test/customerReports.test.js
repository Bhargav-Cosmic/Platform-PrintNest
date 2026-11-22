import test from 'node:test';
import assert from 'node:assert/strict';
import { getCustomerFinancialSummary } from '../routes/customer.js';

test('customer payment summary separates paid revenue from counter amounts due', () => {
  const summary = getCustomerFinancialSummary([
    {
      payment: { status: 'paid' },
      pricing_breakdown: { total_amount: 25, pages: 10 },
      print_config: { copies: 2 }
    },
    {
      payment: { status: 'pay_at_counter' },
      pricing_breakdown: { total_amount: 40, pages: 8 },
      print_config: { copies: 1 }
    },
    {
      payment: { status: 'pending' },
      pricing_breakdown: { total_amount: 15, pages: 5 },
      print_config: { copies: 1 }
    }
  ]);

  assert.deepEqual(summary, {
    total_spent: 25,
    counter_due: 40,
    total_pages: 20,
    total_orders: 3,
    paid_orders_count: 1,
    counter_due_count: 1
  });
});
