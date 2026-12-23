const test = require('node:test');
const assert = require('node:assert/strict');

const {
  generateCardCode,
  buildSignedQrPayload,
  verifySignedQrPayload,
  computeLoyaltyRewardDiscount,
  applyEarnCalculation,
  earnLoyaltyForOrder,
  redeemLoyaltyReward,
  reverseLoyaltyForOrder,
  ensureOrBackfillLoyaltyCard,
} = require('./loyalty-ledger');

// ----------------------------------------------------------------------
// Minimal in-memory Firestore mock supporting doc, collection, where, get,
// set, update, and runTransaction.
// ----------------------------------------------------------------------

function createMockFirestore(initialDocs = {}) {
  const store = new Map();
  Object.entries(initialDocs).forEach(([path, data]) => {
    store.set(path, structuredClone(data));
  });

  function makeDocRef(path) {
    const parts = path.split('/');
    return {
      path,
      id: parts[parts.length - 1],
      async get() {
        const exists = store.has(path);
        const data = exists ? structuredClone(store.get(path)) : undefined;
        return {
          id: parts[parts.length - 1],
          exists,
          data: () => data,
        };
      },
      async set(data, options) {
        if (options && options.merge && store.has(path)) {
          store.set(path, { ...store.get(path), ...structuredClone(data) });
        } else {
          store.set(path, structuredClone(data));
        }
      },
      async update(patch) {
        if (!store.has(path)) {
          throw new Error(`Document not found: ${path}`);
        }
        store.set(path, { ...store.get(path), ...structuredClone(patch) });
      },
    };
  }

  function makeQuery(collectionPath, filters = []) {
    return {
      where(field, op, value) {
        return makeQuery(collectionPath, [...filters, { field, op, value }]);
      },
      async get() {
        const prefix = `${collectionPath}/`;
        const docs = [];
        for (const [path, data] of store.entries()) {
          if (!path.startsWith(prefix)) continue;
          const rest = path.slice(prefix.length);
          if (rest.includes('/')) continue; // direct children only
          const matches = filters.every(({ field, op, value }) => {
            if (op === '==') return data[field] === value;
            if (op === 'in') return Array.isArray(value) && value.includes(data[field]);
            throw new Error(`Unsupported mock operator: ${op}`);
          });
          if (matches) {
            const clone = structuredClone(data);
            docs.push({
              id: rest,
              exists: true,
              data: () => clone,
            });
          }
        }
        return {
          empty: docs.length === 0,
          size: docs.length,
          docs,
        };
      },
    };
  }

  return {
    _store: store,
    doc(path) {
      return makeDocRef(path);
    },
    collection(collectionPath) {
      const query = makeQuery(collectionPath);
      return {
        ...query,
        doc(id) {
          return makeDocRef(`${collectionPath}/${id}`);
        },
      };
    },
    async runTransaction(fn) {
      const staged = new Map();
      const tx = {
        async get(ref) {
          const exists = store.has(ref.path);
          const data = exists ? structuredClone(store.get(ref.path)) : undefined;
          return {
            id: ref.id,
            exists,
            data: () => data,
          };
        },
        set(ref, data, options) {
          staged.set(ref.path, { type: 'set', data: structuredClone(data), options });
        },
        update(ref, patch) {
          staged.set(ref.path, { type: 'update', data: structuredClone(patch) });
        },
      };
      const result = await fn(tx);
      for (const [path, op] of staged.entries()) {
        if (op.type === 'set') {
          if (op.options && op.options.merge && store.has(path)) {
            store.set(path, { ...store.get(path), ...op.data });
          } else {
            store.set(path, op.data);
          }
        } else if (op.type === 'update') {
          if (!store.has(path)) {
            throw new Error(`Document not found in tx.update: ${path}`);
          }
          store.set(path, { ...store.get(path), ...op.data });
        }
      }
      return result;
    },
  };
}

const HMAC_SECRET = '0123456789abcdef0123456789abcdef';

const BASE_LOYALTY_CONFIG = {
  enabled: true,
  stampsGoal: 5,
  reaisPerPoint: 10,
  minOrderValue: 20,
  rewardType: 'discount_fixed',
  rewardValue: 15,
  rewardDescription: 'R$ 15 de desconto',
};

// ----------------------------------------------------------------------
// 1. Card code & Signed QR Payload
// ----------------------------------------------------------------------

test('generateCardCode produces deterministic FID-XXXX-YYYY uppercase code', () => {
  const code1 = generateCardCode('ent-1', '91988887777');
  const code2 = generateCardCode('ent-1', '91988887777');
  const codeOther = generateCardCode('ent-2', '91988887777');

  assert.equal(code1, code2);
  assert.match(code1, /^FID-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.notEqual(code1, codeOther);
});

test('buildSignedQrPayload and verifySignedQrPayload verify valid QR and reject tampering', () => {
  const qr = buildSignedQrPayload({
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    cardCode: 'FID-8K4P-2910',
    hmacSecret: HMAC_SECRET,
  });

  assert.match(qr, /^FID1:ent-1:91988887777:FID-8K4P-2910:[0-9a-f]{16}$/);

  const ok = verifySignedQrPayload(qr, HMAC_SECRET);
  assert.deepEqual(ok, {
    ok: true,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    cardCode: 'FID-8K4P-2910',
  });

  // Tampered enterpriseId
  assert.equal(verifySignedQrPayload(qr.replace('ent-1', 'ent-2'), HMAC_SECRET).ok, false);

  // Tampered phoneDigits
  assert.equal(
    verifySignedQrPayload(qr.replace('91988887777', '91988887778'), HMAC_SECRET).ok,
    false
  );

  // Tampered signature
  const lastChar = qr.slice(-1) === 'a' ? 'b' : 'a';
  assert.equal(verifySignedQrPayload(`${qr.slice(0, -1)}${lastChar}`, HMAC_SECRET).ok, false);

  // Wrong secret
  assert.equal(verifySignedQrPayload(qr, 'ffffffffffffffffffffffffffffffff').ok, false);

  // Malformed prefix / format
  assert.equal(verifySignedQrPayload(qr.replace('FID1:', 'FID2:'), HMAC_SECRET).ok, false);
  assert.equal(verifySignedQrPayload('not-a-qr', HMAC_SECRET).ok, false);
  assert.equal(verifySignedQrPayload('', HMAC_SECRET).ok, false);
});

// ----------------------------------------------------------------------
// 2. Reward discount calculation
// ----------------------------------------------------------------------

test('computeLoyaltyRewardDiscount handles discount_fixed, cap at subtotal, discount_percent, and free_product', () => {
  const fixed = computeLoyaltyRewardDiscount(
    { rewardType: 'discount_fixed', rewardValue: 15, rewardDescription: 'R$ 15 off' },
    50
  );
  assert.equal(fixed.discountAmount, 15);
  assert.equal(fixed.label, 'R$ 15 off');

  // Capped at subtotal
  const fixedCapped = computeLoyaltyRewardDiscount(
    { rewardType: 'discount_fixed', rewardValue: 30 },
    18.5
  );
  assert.equal(fixedCapped.discountAmount, 18.5);

  // Percent with 2-decimal rounding
  const percent = computeLoyaltyRewardDiscount(
    { rewardType: 'discount_percent', rewardValue: 15, rewardDescription: '15% OFF' },
    33.33
  );
  assert.equal(percent.discountAmount, 5);
  assert.equal(percent.label, '15% OFF');

  // Percent > 100 capped at subtotal
  const percentCapped = computeLoyaltyRewardDiscount(
    { rewardType: 'discount_percent', rewardValue: 150 },
    40
  );
  assert.equal(percentCapped.discountAmount, 40);

  // Free product
  const free = computeLoyaltyRewardDiscount(
    { rewardType: 'free_product', rewardValue: 0, rewardDescription: 'Açaí 300ml grátis' },
    45
  );
  assert.equal(free.discountAmount, 0);
  assert.equal(free.label, 'Açaí 300ml grátis');
});

// ----------------------------------------------------------------------
// 3. Pure earn calculation
// ----------------------------------------------------------------------

test('applyEarnCalculation handles below minOrderValue, mid-cycle stamp, and cycle completion', () => {
  const baseCard = {
    stampsCount: 2,
    pointsBalance: 20,
    completedCycles: 0,
    rewardsAvailable: 0,
    totalOrdersCount: 2,
    totalEligibleSpent: 60,
  };

  // Below minOrderValue
  const underMin = applyEarnCalculation({
    card: baseCard,
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    orderTotal: 19.99,
    storeName: 'Super Açaí',
  });
  assert.equal(underMin.stampsDelta, 0);
  assert.equal(underMin.pointsDelta, 0);
  assert.equal(underMin.rewardsDelta, 0);
  assert.equal(underMin.nextCard.stampsCount, 2);
  assert.equal(underMin.nextCard.pointsBalance, 20);

  // Mid-cycle stamp
  const midCycle = applyEarnCalculation({
    card: baseCard,
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    orderTotal: 35,
    storeName: 'Super Açaí',
  });
  assert.equal(midCycle.stampsDelta, 1);
  assert.equal(midCycle.pointsDelta, 3);
  assert.equal(midCycle.rewardsDelta, 0);
  assert.equal(midCycle.nextCard.stampsCount, 3);
  assert.equal(midCycle.nextCard.pointsBalance, 23);
  assert.equal(midCycle.nextCard.totalOrdersCount, 3);
  assert.equal(midCycle.nextCard.totalEligibleSpent, 95);
  assert.match(midCycle.alertMessage, /3\/5/);

  // Cycle completion (4 -> 0, completedCycles +1, rewardsAvailable +1)
  const nearCompleteCard = {
    stampsCount: 4,
    pointsBalance: 40,
    completedCycles: 0,
    rewardsAvailable: 0,
    totalOrdersCount: 4,
    totalEligibleSpent: 100,
  };
  const complete = applyEarnCalculation({
    card: nearCompleteCard,
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    orderTotal: 35,
    storeName: 'Super Açaí',
  });
  assert.equal(complete.stampsDelta, 1);
  assert.equal(complete.pointsDelta, 3);
  assert.equal(complete.rewardsDelta, 1);
  assert.equal(complete.nextCard.stampsCount, 0);
  assert.equal(complete.nextCard.completedCycles, 1);
  assert.equal(complete.nextCard.rewardsAvailable, 1);
  assert.equal(complete.nextCard.pointsBalance, 43);
  assert.match(complete.alertMessage, /Parabéns/);
});

// ----------------------------------------------------------------------
// 4. Firestore transactions: earn, redeem, reversal, backfill
// ----------------------------------------------------------------------

test('earnLoyaltyForOrder credits once and is idempotent on duplicate sourceId', async () => {
  const db = createMockFirestore();

  const first = await earnLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '(91) 98888-7777',
    customerName: 'Maria Silva',
    sourceType: 'online',
    sourceId: 'ord-100',
    orderTotal: 45,
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    storeName: 'Super Açaí',
    hmacSecret: HMAC_SECRET,
    issuerId: '338800000001',
    actorUid: 'staff-1',
  });

  assert.equal(first.ok, true);
  assert.equal(first.alreadyProcessed, undefined);
  assert.equal(first.card.phoneDigits, '91988887777');
  assert.equal(first.card.stampsCount, 1);
  assert.equal(first.card.pointsBalance, 4);
  assert.equal(first.card.totalOrdersCount, 1);
  assert.equal(first.card.totalEligibleSpent, 45);
  assert.equal(first.card.appleSerialNumber, null);
  assert.equal(first.card.appleWalletIssuedAt, null);
  assert.equal(first.card.googleObjectId, null);
  assert.equal(first.card.googleWalletIssuedAt, null);
  assert.equal(verifySignedQrPayload(first.card.qrPayload, HMAC_SECRET).ok, true);

  // Second call with same sourceType + sourceId must NOT double-credit
  const duplicate = await earnLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    customerName: 'Maria Silva',
    sourceType: 'online',
    sourceId: 'ord-100',
    orderTotal: 45,
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    storeName: 'Super Açaí',
    hmacSecret: HMAC_SECRET,
    issuerId: '338800000001',
    actorUid: 'staff-1',
  });

  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.alreadyProcessed, true);
  assert.equal(duplicate.card.stampsCount, 1);
  assert.equal(duplicate.card.pointsBalance, 4);

  // Disabled config skips cleanly
  const skipped = await earnLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    customerName: 'Maria Silva',
    sourceType: 'online',
    sourceId: 'ord-101',
    orderTotal: 45,
    loyaltyConfig: { ...BASE_LOYALTY_CONFIG, enabled: false },
    storeName: 'Super Açaí',
    hmacSecret: HMAC_SECRET,
  });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.skipped, true);
});

test('redeemLoyaltyReward succeeds, is idempotent, and rejects when no reward available', async () => {
  const db = createMockFirestore({
    'enterprises/ent-1/loyaltyCards/91988887777': {
      phoneDigits: '91988887777',
      customerName: 'Maria Silva',
      cardCode: 'FID-AAAA-BBBB',
      qrPayload: '',
      stampsCount: 1,
      pointsBalance: 50,
      completedCycles: 1,
      rewardsAvailable: 1,
      rewardsRedeemed: 0,
      totalOrdersCount: 6,
      totalEligibleSpent: 200,
      lastMessage: '',
      lastUpdatedAt: '2026-12-20T00:00:00.000Z',
      appleSerialNumber: 'ent-1_91988887777',
      googleObjectId: '338800000001.card_ent-1_91988887777',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
  });

  const redeemed = await redeemLoyaltyReward({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    sourceType: 'pos',
    sourceId: 'sale-500',
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    storeName: 'Super Açaí',
    actorUid: 'cashier-1',
  });

  assert.equal(redeemed.ok, true);
  assert.equal(redeemed.card.rewardsAvailable, 0);
  assert.equal(redeemed.card.rewardsRedeemed, 1);

  // Idempotent retry with same sourceId
  const retry = await redeemLoyaltyReward({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    sourceType: 'pos',
    sourceId: 'sale-500',
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    storeName: 'Super Açaí',
    actorUid: 'cashier-1',
  });
  assert.equal(retry.ok, true);
  assert.equal(retry.alreadyProcessed, true);
  assert.equal(retry.card.rewardsRedeemed, 1);

  // New redemption attempt when rewardsAvailable === 0
  const rejected = await redeemLoyaltyReward({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    sourceType: 'pos',
    sourceId: 'sale-501',
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    storeName: 'Super Açaí',
    actorUid: 'cashier-1',
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.reason, 'no_reward_available');
});

test('reverseLoyaltyForOrder reverses earn, is idempotent, and clamps balances at zero', async () => {
  const db = createMockFirestore();

  await earnLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    customerName: 'Maria Silva',
    sourceType: 'online',
    sourceId: 'ord-200',
    orderTotal: 55,
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    storeName: 'Super Açaí',
    hmacSecret: HMAC_SECRET,
    issuerId: '338800000001',
    actorUid: 'staff-1',
  });

  const reversed = await reverseLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    sourceType: 'online',
    sourceId: 'ord-200',
    storeName: 'Super Açaí',
    actorUid: 'staff-1',
  });

  assert.equal(reversed.ok, true);
  assert.equal(reversed.card.stampsCount, 0);
  assert.equal(reversed.card.pointsBalance, 0);
  assert.equal(reversed.card.totalOrdersCount, 0);
  assert.equal(reversed.card.totalEligibleSpent, 0);

  // Idempotent second reversal
  const second = await reverseLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    sourceType: 'online',
    sourceId: 'ord-200',
    storeName: 'Super Açaí',
    actorUid: 'staff-1',
  });
  assert.equal(second.ok, true);
  assert.equal(second.alreadyProcessed, true);

  // Reversal when original earn does not exist
  const missing = await reverseLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    sourceType: 'online',
    sourceId: 'ord-999',
    storeName: 'Super Açaí',
  });
  assert.equal(missing.ok, true);
  assert.equal(missing.skipped, true);
  assert.equal(missing.reason, 'earn_not_found');

  // Non-negative clamp test: manually lower card points below earn pointsDelta
  await db.doc('enterprises/ent-1/loyaltyCards/91988887777').set(
    {
      stampsCount: 0,
      pointsBalance: 2,
      rewardsAvailable: 0,
      completedCycles: 0,
      totalOrdersCount: 1,
      totalEligibleSpent: 10,
    },
    { merge: true }
  );
  await db.doc('enterprises/ent-1/loyaltyLedger/online_ord-201').set({
    phoneDigits: '91988887777',
    type: 'earn',
    sourceType: 'online',
    sourceId: 'ord-201',
    orderTotal: 50,
    stampsDelta: 1,
    pointsDelta: 5,
    rewardsDelta: 1,
    createdAt: '2026-12-20T00:00:00.000Z',
  });

  const clamped = await reverseLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    sourceType: 'online',
    sourceId: 'ord-201',
    storeName: 'Super Açaí',
  });
  assert.equal(clamped.ok, true);
  assert.equal(clamped.card.stampsCount, 0);
  assert.equal(clamped.card.pointsBalance, 0);
  assert.equal(clamped.card.rewardsAvailable, 0);
  assert.equal(clamped.card.totalEligibleSpent, 0);
});

test('reverseLoyaltyForOrder restores pre-wrap stampsCount when reversing a cycle-completing order', async () => {
  const db = createMockFirestore({
    'enterprises/ent-1/loyaltyCards/91988887777': {
      phoneDigits: '91988887777',
      customerName: 'Maria Silva',
      cardCode: 'FID-AAAA-BBBB',
      qrPayload: '',
      stampsCount: 4,
      pointsBalance: 40,
      completedCycles: 0,
      rewardsAvailable: 0,
      rewardsRedeemed: 0,
      totalOrdersCount: 4,
      totalEligibleSpent: 200,
      lastMessage: '',
      lastUpdatedAt: '2026-12-20T00:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
  });

  const earned = await earnLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    customerName: 'Maria Silva',
    sourceType: 'online_order',
    sourceId: 'ord-cycle-5',
    orderTotal: 50,
    loyaltyConfig: BASE_LOYALTY_CONFIG, // stampsGoal: 5
    storeName: 'Super Açaí',
    hmacSecret: HMAC_SECRET,
    actorUid: 'staff-1',
  });
  assert.equal(earned.card.stampsCount, 0);
  assert.equal(earned.card.rewardsAvailable, 1);
  assert.equal(earned.card.completedCycles, 1);

  const reversed = await reverseLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    sourceType: 'online_order',
    sourceId: 'ord-cycle-5',
    storeName: 'Super Açaí',
    actorUid: 'staff-1',
  });
  assert.equal(reversed.ok, true);
  assert.equal(reversed.card.stampsCount, 4);
  assert.equal(reversed.card.rewardsAvailable, 0);
  assert.equal(reversed.card.completedCycles, 0);
});

test('ensureOrBackfillLoyaltyCard writes per-order ledger docs preventing double-credit with earnLoyaltyForOrder', async () => {
  const db = createMockFirestore({
    'enterprises/ent-1/onlineOrders/ord-race-1': {
      customerPhoneDigits: '91988887777',
      status: 'accepted',
      total: 40,
      createdAt: '2026-12-20T10:00:00.000Z',
    },
  });

  const card = await ensureOrBackfillLoyaltyCard({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    customerName: 'Maria Silva',
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    storeName: 'Super Açaí',
    hmacSecret: HMAC_SECRET,
  });
  assert.equal(card.stampsCount, 1);
  assert.equal(card.totalOrdersCount, 1);

  // Subsequent earnLoyaltyForOrder for the same order must be a no-op (alreadyProcessed)
  const earnAttempt = await earnLoyaltyForOrder({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    customerName: 'Maria Silva',
    sourceType: 'online_order',
    sourceId: 'ord-race-1',
    orderTotal: 40,
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    storeName: 'Super Açaí',
    hmacSecret: HMAC_SECRET,
  });
  assert.equal(earnAttempt.ok, true);
  assert.equal(earnAttempt.alreadyProcessed, true);
  assert.equal(earnAttempt.card.stampsCount, 1);
});

test('ensureOrBackfillLoyaltyCard backfills eligible online orders, ignores pending/rejected, and does not duplicate on second call', async () => {
  const db = createMockFirestore({
    'enterprises/ent-1/onlineOrders/o1': {
      customerPhoneDigits: '91988887777',
      status: 'delivered',
      total: 30,
      createdAt: '2026-12-01T10:00:00.000Z',
    },
    'enterprises/ent-1/onlineOrders/o2': {
      customerPhoneDigits: '91988887777',
      status: 'accepted',
      total: 25,
      createdAt: '2026-12-02T10:00:00.000Z',
    },
    'enterprises/ent-1/onlineOrders/o3': {
      customerPhoneDigits: '91988887777',
      status: 'completed',
      total: 10, // below minOrderValue (20) -> ignored
      createdAt: '2026-12-03T10:00:00.000Z',
    },
    'enterprises/ent-1/onlineOrders/o4': {
      customerPhoneDigits: '91988887777',
      status: 'pending', // not eligible -> ignored
      total: 80,
      createdAt: '2026-12-04T10:00:00.000Z',
    },
    'enterprises/ent-1/onlineOrders/o5': {
      customerPhoneDigits: '91988887777',
      status: 'rejected', // not eligible -> ignored
      total: 90,
      createdAt: '2026-12-05T10:00:00.000Z',
    },
    'enterprises/ent-1/onlineOrders/o6': {
      customerPhoneDigits: '91911112222', // other customer -> ignored
      status: 'delivered',
      total: 100,
      createdAt: '2026-12-06T10:00:00.000Z',
    },
  });

  const card1 = await ensureOrBackfillLoyaltyCard({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '+55 (91) 98888-7777',
    customerName: 'Maria Silva',
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    storeName: 'Super Açaí',
    hmacSecret: HMAC_SECRET,
    issuerId: '338800000001',
  });

  assert.equal(card1.phoneDigits, '91988887777');
  assert.equal(card1.stampsCount, 2);
  assert.equal(card1.pointsBalance, 5); // floor(30/10)=3 + floor(25/10)=2
  assert.equal(card1.totalOrdersCount, 2);
  assert.equal(card1.totalEligibleSpent, 55);
  assert.equal(verifySignedQrPayload(card1.qrPayload, HMAC_SECRET).ok, true);

  // Second call returns existing card without re-running backfill
  const card2 = await ensureOrBackfillLoyaltyCard({
    db,
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    customerName: 'Maria Silva',
    loyaltyConfig: BASE_LOYALTY_CONFIG,
    storeName: 'Super Açaí',
    hmacSecret: HMAC_SECRET,
    issuerId: '338800000001',
  });

  assert.equal(card2.stampsCount, 2);
  assert.equal(card2.pointsBalance, 5);
  assert.equal(card2.cardCode, card1.cardCode);
});
