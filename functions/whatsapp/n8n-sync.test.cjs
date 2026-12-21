const test = require('node:test');
const assert = require('node:assert/strict');

const {
  brPhonesMatch,
  normalizeBrPhoneKey,
  buildN8nTenantSnapshot,
  pushTenantSnapshotToN8n,
  buildCustomerContextPayload,
  buildWhatsappOrderDocument,
} = require('./n8n-sync');

test('buildN8nTenantSnapshot builds clean multi-tenant payload for Redis', () => {
  const snapshot = buildN8nTenantSnapshot({
    enterpriseId: 'ent-ds3i',
    enterprise: {
      tradeName: 'DS3I Desenvolvimento',
      onlineStore: {
        slug: 'ds3i',
        openingHours: [{ day: 1, open: '08:00', close: '18:00', closed: false }],
      },
      whatsappIntegration: {
        enabled: true,
        instanceName: 'ULTRA_DS3I',
        ownerAlertPhone: '(91) 98888-7777',
        autoReply: { enabled: true, cooldownHours: 6, onlyWhenStoreClosed: false },
        aiAssistant: { enabled: true, assistantName: 'Assistente DS3I', tone: 'friendly' },
      },
    },
    storeContext: {
      storeName: 'DS3I Desenvolvimento',
      slug: 'ds3i',
      catalogUrl: 'https://app.ds3i.com.br/p/ds3i',
      estimatedMinutes: 30,
      acceptDelivery: true,
      acceptPickup: true,
      defaultDeliveryFee: 5,
      paymentMethods: ['pix', 'cash'],
      products: [
        { name: 'Açaí 500ml', category: 'Açaís', price: 22.5, description: 'Puro' },
      ],
    },
    nowIso: '2026-12-21T21:30:00.000Z',
  });

  assert.equal(snapshot.enterpriseId, 'ent-ds3i');
  assert.equal(snapshot.instanceName, 'ULTRA_DS3I');
  assert.equal(snapshot.enabled, true);
  assert.equal(snapshot.catalogUrl, 'https://app.ds3i.com.br/p/ds3i');
  assert.equal(snapshot.ownerAlertPhone, '5591988887777');
  assert.equal(snapshot.autoReply.enabled, true);
  assert.equal(snapshot.aiAssistant.assistantName, 'Assistente DS3I');
  assert.equal(snapshot.products.length, 1);
  assert.equal(snapshot.openingHours.length, 1);
  assert.equal(snapshot.syncedAt, '2026-12-21T21:30:00.000Z');
});

test('pushTenantSnapshotToN8n skips gracefully when syncUrl is empty', async () => {
  const res = await pushTenantSnapshotToN8n({
    syncUrl: '',
    syncSecret: 'sec',
    snapshot: { instanceName: 'ULTRA_DS3I' },
  });
  assert.deepEqual(res, { synced: false, warning: null });
});

test('pushTenantSnapshotToN8n sends x-erp-sync-secret header and returns synced true on 200', async () => {
  let captured = null;
  const fakeFetch = async (url, init) => {
    captured = { url, init };
    return { ok: true, status: 200, text: async () => '{"ok":true}' };
  };

  const res = await pushTenantSnapshotToN8n({
    syncUrl: 'https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync',
    syncSecret: 'secret-123',
    snapshot: { instanceName: 'ULTRA_DS3I', enabled: true },
    fetchImpl: fakeFetch,
  });

  assert.deepEqual(res, { synced: true, warning: null });
  assert.equal(captured.url, 'https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers['x-erp-sync-secret'], 'secret-123');
  assert.equal(JSON.parse(captured.init.body).instanceName, 'ULTRA_DS3I');
});

test('pushTenantSnapshotToN8n returns non-fatal warning on HTTP error or network failure', async () => {
  const errFetch = async () => ({
    ok: false,
    status: 401,
    text: async () => '{"error":"unauthorized"}',
  });

  const res401 = await pushTenantSnapshotToN8n({
    syncUrl: 'https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync',
    syncSecret: 'wrong',
    snapshot: { instanceName: 'ULTRA_DS3I' },
    fetchImpl: errFetch,
  });
  assert.equal(res401.synced, false);
  assert.ok(res401.warning.includes('401'));

  const throwFetch = async () => {
    throw new Error('ECONNREFUSED');
  };
  const resNet = await pushTenantSnapshotToN8n({
    syncUrl: 'https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync',
    syncSecret: 'sec',
    snapshot: { instanceName: 'ULTRA_DS3I' },
    fetchImpl: throwFetch,
  });
  assert.equal(resNet.synced, false);
  assert.ok(resNet.warning.includes('ECONNREFUSED'));
});

test('brPhonesMatch handles Brazilian 9th digit omission in WhatsApp JIDs', () => {
  assert.equal(normalizeBrPhoneKey('554199601055'), '4199601055');
  assert.equal(normalizeBrPhoneKey('(41) 99960-1055'), '4199601055');
  assert.equal(normalizeBrPhoneKey('5541999601055'), '4199601055');
  assert.equal(brPhonesMatch('554199601055', '(41) 99960-1055'), true);
  assert.equal(brPhonesMatch('554199601055', '41999601055'), true);
  assert.equal(brPhonesMatch('554199601055', '5511999601055'), false);
  assert.equal(brPhonesMatch('12345', '554199601055'), false);
});

test('buildCustomerContextPayload merges customer profile and latest online order', () => {
  const ctx = buildCustomerContextPayload({
    customer: {
      id: 'cust-1',
      name: 'Francisco Freitas Jr',
      phone: '(41) 99960-1055',
      address: 'Rua XV de Novembro',
      addressNumber: '123',
      neighborhood: 'Centro',
      city: 'Curitiba',
      state: 'PR',
      zipCode: '80020-310',
    },
    orders: [
      {
        id: 'ord-old',
        code: 'PED-001',
        status: 'delivered',
        fulfillmentStatus: 'delivered',
        createdAt: '2026-12-10T18:00:00.000Z',
        total: 25,
        deliveryType: 'delivery',
        paymentMethod: 'pix',
        items: [{ productName: 'Açaí 300ml', qty: 1, unitPrice: 25 }],
      },
      {
        id: 'ord-new',
        code: 'PED-009',
        status: 'accepted',
        fulfillmentStatus: 'delivered',
        createdAt: '2026-12-20T20:00:00.000Z',
        total: 48.5,
        deliveryType: 'delivery',
        paymentMethod: 'pix',
        items: [{ productName: 'Açaí 700ml', qty: 2, unitPrice: 24.25 }],
      },
    ],
  });

  assert.equal(ctx.found, true);
  assert.equal(ctx.source, 'customers');
  assert.equal(ctx.customer.name, 'Francisco Freitas Jr');
  assert.ok(ctx.customer.fullAddress.includes('Rua XV de Novembro, 123'));
  assert.equal(ctx.lastOrder.code, 'PED-009');
  assert.equal(ctx.lastOrder.statusLabel, 'Entregue');
  assert.equal(ctx.lastOrder.total, 48.5);
  assert.equal(ctx.lastOrder.items[0].name, 'Açaí 700ml');
  assert.equal(ctx.recentOrdersCount, 2);
});

test('buildCustomerContextPayload returns found false when no match', () => {
  const ctx = buildCustomerContextPayload({});
  assert.equal(ctx.found, false);
  assert.equal(ctx.customer, null);
  assert.equal(ctx.lastOrder, null);
});

test('buildWhatsappOrderDocument computes real server prices, promo and delivery fee', () => {
  const res = buildWhatsappOrderDocument({
    enterprise: {
      tradeName: 'DS3I Desenvolvimento',
      onlineStore: { acceptDelivery: true, acceptPickup: true, defaultDeliveryFee: 8 },
    },
    products: [
      {
        id: 'prod-burger',
        name: 'Smash Burger Artesanal Duplo Bacon',
        sku: 'SMASH-01',
        unit: 'un',
        salePrice: 34,
        promoActive: true,
        discountType: 'percent',
        discountValue: 10,
        active: true,
        availableOnline: true,
      },
    ],
    input: {
      customerName: 'Francisco Freitas Jr',
      customerPhone: '554199601055',
      customerAddress: 'Rua Eurides Maciel de Almeida, 296 - Uberaba, Curitiba - PR',
      deliveryType: 'delivery',
      paymentMethod: 'pix',
      items: [{ productId: 'prod-burger', qty: 2, notes: 'Sem cebola' }],
    },
    code: 'OL-20261221-TEST',
    timestamp: '2026-12-21T22:40:00.000Z',
  });

  assert.equal(res.ok, true);
  assert.equal(res.docData.code, 'OL-20261221-TEST');
  assert.equal(res.docData.orderSource, 'whatsapp');
  assert.equal(res.docData.status, 'pending');
  assert.equal(res.docData.fulfillmentStatus, 'pending');
  assert.equal(res.docData.items[0].unitPrice, 30.6);
  assert.equal(res.docData.items[0].lineTotal, 61.2);
  assert.equal(res.docData.subtotal, 61.2);
  assert.equal(res.docData.deliveryFee, 8);
  assert.equal(res.docData.total, 69.2);
  assert.equal(res.docData.paymentChannel, 'online');
  assert.equal(res.docData.paymentStatus, 'awaiting_confirmation');
});

test('buildWhatsappOrderDocument rejects delivery without address and unavailable products', () => {
  const noAddr = buildWhatsappOrderDocument({
    enterprise: { onlineStore: { acceptDelivery: true, defaultDeliveryFee: 8 } },
    products: [{ id: 'p1', name: 'Açaí 500ml', salePrice: 26, active: true }],
    input: {
      customerName: 'Ana',
      customerPhone: '5541999999999',
      deliveryType: 'delivery',
      paymentMethod: 'dinheiro',
      items: [{ productId: 'p1', qty: 1 }],
    },
  });
  assert.equal(noAddr.ok, false);
  assert.equal(noAddr.errorCode, 'address_required');

  const pickupOk = buildWhatsappOrderDocument({
    enterprise: { onlineStore: { acceptPickup: true, defaultDeliveryFee: 8 } },
    products: [{ id: 'p1', name: 'Açaí 500ml', salePrice: 26, active: true }],
    input: {
      customerName: 'Ana',
      customerPhone: '5541999999999',
      deliveryType: 'pickup',
      paymentMethod: 'dinheiro',
      items: [{ name: 'Açaí 500ml', qty: 1 }],
    },
  });
  assert.equal(pickupOk.ok, true);
  assert.equal(pickupOk.docData.deliveryFee, 0);
  assert.equal(pickupOk.docData.total, 26);
  assert.equal(pickupOk.docData.paymentMethod, 'cash');
});
