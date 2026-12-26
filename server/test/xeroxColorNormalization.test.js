import test from 'node:test';
import assert from 'node:assert/strict';
import { handleCanonicalOrderCreation } from '../routes/orders.js';
import { shopRepository, orderRepository } from '../repositories/index.js';

function createMockRes() {
  return {
    statusCode: 200,
    data: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.data = body;
      return this;
    }
  };
}

test('Canonical order creation forces color=bw inside order.files[].settings and order.print_config when printType is xerox', async () => {
  const shop = await shopRepository.getById('shop_smart_print');
  assert.ok(shop, 'Default shop should exist');

  const req = {
    app: { get: () => null },
    body: {
      shopId: shop.id,
      customer_name: 'Xerox Normalization Test',
      customer_phone: '9988776600',
      paymentMethod: 'cash',
      files: [
        {
          storedName: 'doc_sample.pdf',
          originalName: 'xerox_doc.pdf',
          pages: 2,
          settings: {
            printType: 'xerox',
            color: 'color',
            sides: 'double_long',
            copies: 1,
            pageRange: 'all'
          }
        },
        {
          storedName: 'doc_sample.pdf',
          originalName: 'printer_doc.pdf',
          pages: 1,
          settings: {
            printType: 'print',
            color: 'color',
            sides: 'single',
            copies: 1,
            pageRange: 'all'
          }
        }
      ]
    }
  };

  const res = createMockRes();
  await handleCanonicalOrderCreation(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.data.success, true);

  const createdOrder = await orderRepository.getById(res.data.data.id);
  assert.ok(createdOrder);
  assert.equal(createdOrder.print_config.print_type, 'xerox');
  assert.equal(createdOrder.print_config.color_mode, 'bw');
  assert.equal(createdOrder.files[0].settings.printType, 'xerox');
  assert.equal(createdOrder.files[0].settings.print_type, 'xerox');
  assert.equal(createdOrder.files[0].settings.color, 'bw');
  assert.equal(createdOrder.files[0].settings.color_mode, 'bw');

  // Second file with printType='print' preserves color='color' independently
  assert.equal(createdOrder.files[1].settings.printType, 'print');
  assert.equal(createdOrder.files[1].settings.color, 'color');
  assert.equal(createdOrder.files[1].settings.color_mode, 'color');
});
