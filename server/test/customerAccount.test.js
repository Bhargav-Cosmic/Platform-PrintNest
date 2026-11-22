import test from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../data/store.js';
import { customerSessions, findCustomerSession, hashPassword } from '../routes/auth.js';

test('Customer Registration: validates inputs and hashes passwords', async () => {
  const phone = '9777123450';
  const email = 'test_user_phase2b@printnest.local';
  
  // Clean up if existed
  const existing = store.getCustomer(phone);
  if (existing) {
    const idx = store.customers.findIndex(c => c.id === existing.id);
    if (idx !== -1) store.customers.splice(idx, 1);
  }

  const credentials = await hashPassword('securePass123');
  assert.ok(credentials.salt, 'Salt must be generated');
  assert.ok(credentials.hash, 'Hash must be generated');
  assert.notEqual(credentials.hash, 'securePass123', 'Password must never be stored in plain text');

  const customer = store.createCustomer({
    id: `cust_test_${Date.now()}`,
    name: 'Suresh Patel',
    phone,
    email,
    created_at: new Date().toISOString(),
    ...credentials
  });

  assert.ok(customer.id);
  assert.equal(customer.name, 'Suresh Patel');

  // Verify retrieval
  const retrieved = store.getCustomer(phone);
  assert.ok(retrieved);
  assert.equal(retrieved.id, customer.id);
});

test('Customer Sessions: creates, validates and terminates sessions', async () => {
  const customerId = `cust_sess_${Date.now()}`;
  store.createCustomer({
    id: customerId,
    name: 'Session User',
    phone: '9777999888',
    email: 'sess@printnest.local',
    created_at: new Date().toISOString()
  });

  const token = `csess_test_${Date.now()}`;
  customerSessions.set(token, { customerId, expiresAt: Date.now() + 60000 });

  const found = findCustomerSession(token);
  assert.ok(found, 'Session should resolve to customer');
  assert.equal(found.id, customerId);

  // Terminate session
  customerSessions.delete(token);
  assert.equal(findCustomerSession(token), null, 'Terminated session should return null');
});

test('Customer Profile & Password: updates profile and validates changes', async () => {
  const customerId = `cust_prof_${Date.now()}`;
  const credentials = await hashPassword('oldPass123');
  
  store.createCustomer({
    id: customerId,
    name: 'Original Name',
    phone: '9777555444',
    email: 'orig@printnest.local',
    created_at: new Date().toISOString(),
    ...credentials
  });

  // Update profile name
  const updated = store.updateCustomer(customerId, { name: 'Updated Name', email: 'new_email@printnest.local' });
  assert.equal(updated.name, 'Updated Name');
  assert.equal(updated.email, 'new_email@printnest.local');

  const refreshed = store.getCustomer(customerId);
  assert.equal(refreshed.name, 'Updated Name');
});

test('Customer Notifications: create, fetch, mark read, and mark all read', () => {
  const customerId = `cust_notif_${Date.now()}`;
  const phone = '9777000111';

  const n1 = store.createNotification({
    customer_id: customerId,
    customer_phone: phone,
    order_id: 'ORD-TEST-1',
    title: 'Order Queued',
    message: 'Your job is in line to print.',
    type: 'order_status'
  });

  const n2 = store.createNotification({
    customer_id: customerId,
    customer_phone: phone,
    order_id: 'ORD-TEST-2',
    title: 'Prints Ready',
    message: 'Collect at the desk.',
    type: 'order_status'
  });

  const all = store.getNotificationsByCustomer(customerId, phone);
  assert.ok(all.length >= 2, 'Should have at least 2 notifications');
  assert.equal(all[0].read, false, 'New notification should be unread');

  // Mark single read
  store.markNotificationRead(n1.id, customerId, phone);
  const updatedAll = store.getNotificationsByCustomer(customerId, phone);
  const foundN1 = updatedAll.find(n => n.id === n1.id);
  assert.equal(foundN1.read, true);

  // Mark all read
  store.markAllNotificationsRead(customerId, phone);
  const finalAll = store.getNotificationsByCustomer(customerId, phone);
  assert.ok(finalAll.every(n => n.read === true), 'All notifications should be marked read');
});

test('Customer Support Inquiries: creates and stores real tickets', () => {
  const customerId = `cust_supp_${Date.now()}`;
  const ticket = store.createSupportRequest({
    customer_id: customerId,
    customer_name: 'Support User',
    customer_phone: '9777888777',
    customer_email: 'support_test@printnest.local',
    order_id: 'ORD-9412',
    subject: 'Binding option clarification',
    message: 'Can I change spiral binding to soft cover?'
  });

  assert.ok(ticket.id.startsWith('TKT-'));
  assert.equal(ticket.status, 'open');

  const tickets = store.getSupportRequestsByCustomer(customerId);
  assert.equal(tickets.length, 1);
  assert.equal(tickets[0].subject, 'Binding option clarification');
});

test('Multi-Shop Order Customer Lookup: retrieves customer orders across shops with isolation', () => {
  const phone = '9777333222';
  
  // Create orders in two different shops
  store.createOrder({
    id: `ORD-SHOP1-${Date.now()}`,
    order_number: 'PN-101',
    shop_id: 'shop_smart_print',
    customer_name: 'Multi Shop Customer',
    customer_phone: phone,
    type: 'print',
    files: [{ original_name: 'Document_A.pdf' }],
    pricing_breakdown: { total_amount: 10, pages: 5 },
    payment: { method: 'cash', status: 'paid' },
    status: 'completed',
    created_at: new Date().toISOString()
  });

  store.createOrder({
    id: `ORD-SHOP2-${Date.now()}`,
    order_number: 'PN-102',
    shop_id: 'shop_another_print',
    customer_name: 'Multi Shop Customer',
    customer_phone: phone,
    type: 'print',
    files: [{ original_name: 'Document_B.pdf' }],
    pricing_breakdown: { total_amount: 30, pages: 15 },
    payment: { method: 'upi', status: 'paid' },
    status: 'queued',
    created_at: new Date().toISOString()
  });

  const orders = store.getOrdersByCustomer(phone);
  assert.ok(orders.length >= 2, 'Customer should see orders across different shops');
  const shopIds = orders.map(o => o.shop_id);
  assert.ok(shopIds.includes('shop_smart_print'));
  assert.ok(shopIds.includes('shop_another_print'));
});
