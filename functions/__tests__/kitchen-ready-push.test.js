const test = require('node:test');
const assert = require('node:assert/strict');

const { formatKitchenReadyCopy, shouldSendKitchenReadyPush } = require('../table-alerts');

test('kitchen ready copy uses table number and order code', () => {
  assert.deepEqual(formatKitchenReadyCopy({ tableNumber: '3', code: 'A12' }), {
    title: 'Mesa 3: pedido pronto',
    body: 'Pedido #A12 pronto para entregar',
  });
});

test('kitchen ready copy falls back without number or code', () => {
  assert.deepEqual(formatKitchenReadyCopy({}), {
    title: 'Mesa: pedido pronto',
    body: 'Pedido pronto para entregar',
  });
});

test('send kitchen ready only on table transition into ready', () => {
  assert.equal(
    shouldSendKitchenReadyPush(
      { deliveryType: 'table', fulfillmentStatus: 'preparing' },
      'preparing',
      'ready'
    ),
    true
  );
  assert.equal(
    shouldSendKitchenReadyPush(
      { deliveryType: 'table', fulfillmentStatus: 'ready' },
      'ready',
      'ready'
    ),
    false
  );
  assert.equal(
    shouldSendKitchenReadyPush(
      { deliveryType: 'pickup', fulfillmentStatus: 'preparing' },
      'preparing',
      'ready'
    ),
    false
  );
  assert.equal(
    shouldSendKitchenReadyPush(
      { deliveryType: 'table', fulfillmentStatus: 'ready' },
      'ready',
      'delivered'
    ),
    false
  );
});
