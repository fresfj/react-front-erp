const crypto = require('node:crypto');
const { normalizeBrPhoneDigits } = require('../mcp/mcp-auth-otp');

// ----------------------------------------------------------------------
// Omnichannel Loyalty Ledger: pure domain math, HMAC-signed QR payloads,
// and idempotent Firestore transactions (earn, redeem, reversal, backfill).
// ----------------------------------------------------------------------

const CARD_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const ELIGIBLE_ORDER_STATUSES = new Set([
  'accepted',
  'preparing',
  'ready',
  'dispatched',
  'delivered',
  'completed',
]);

const DEFAULT_STAMPS_EXPIRATION_DAYS = 365;

function addDaysIso(iso, days) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + Math.max(0, Number(days) || 0));
  return d.toISOString();
}

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function buildGoogleObjectId(issuerId, enterpriseId, phoneDigits) {
  const suffix = `card_${enterpriseId}_${phoneDigits}`;
  const cleanIssuer = String(issuerId || '').trim();
  return cleanIssuer ? `${cleanIssuer}.${suffix}` : suffix;
}

function buildAppleSerialNumber(enterpriseId, phoneDigits) {
  return `${enterpriseId}_${phoneDigits}`;
}

function generateCardCode(enterpriseId, phoneDigits) {
  const cleanEnterprise = String(enterpriseId || '').trim();
  const cleanPhone = normalizeBrPhoneDigits(phoneDigits);
  const digest = crypto
    .createHash('sha256')
    .update(`${cleanEnterprise}:${cleanPhone}`)
    .digest();

  let chars = '';
  for (let i = 0; i < 8; i += 1) {
    chars += CARD_CODE_ALPHABET[digest[i] & 31];
  }
  return `FID-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

function buildSignedQrPayload({ enterpriseId, phoneDigits, cardCode, hmacSecret }) {
  const cleanEnterprise = String(enterpriseId || '').trim();
  const cleanPhone = normalizeBrPhoneDigits(phoneDigits);
  const cleanCode = String(cardCode || '').trim();
  const secret = String(hmacSecret || '');

  if (!cleanEnterprise || !cleanPhone || !cleanCode || !secret) {
    throw new Error('Missing required fields to build signed QR payload');
  }

  const body = `FID1:${cleanEnterprise}:${cleanPhone}:${cleanCode}`;
  const hmac16 = crypto.createHmac('sha256', secret).update(body).digest('hex').slice(0, 16);
  return `${body}:${hmac16}`;
}

function verifySignedQrPayload(rawQr, hmacSecret) {
  if (typeof rawQr !== 'string' || !rawQr.trim()) {
    return { ok: false, reason: 'empty_qr' };
  }
  const secret = String(hmacSecret || '');
  if (!secret) {
    return { ok: false, reason: 'missing_secret' };
  }

  const parts = rawQr.trim().split(':');
  if (parts.length !== 5) {
    return { ok: false, reason: 'malformed_qr' };
  }

  const [prefix, enterpriseId, phoneDigits, cardCode, sig] = parts;
  if (prefix !== 'FID1') {
    return { ok: false, reason: 'invalid_prefix' };
  }
  if (!enterpriseId || !phoneDigits || !cardCode) {
    return { ok: false, reason: 'missing_fields' };
  }
  if (!/^[0-9a-f]{16}$/i.test(sig)) {
    return { ok: false, reason: 'invalid_signature_format' };
  }

  const body = `FID1:${enterpriseId}:${phoneDigits}:${cardCode}`;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('hex').slice(0, 16);

  const actualBuf = Buffer.from(sig.toLowerCase(), 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, reason: 'invalid_signature' };
  }

  return {
    ok: true,
    enterpriseId,
    phoneDigits,
    cardCode,
  };
}

function computeLoyaltyRewardDiscount(loyaltyConfig, subtotal) {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const rewardType = String(loyaltyConfig?.rewardType || 'discount_fixed');
  const rewardValue = Math.max(0, Number(loyaltyConfig?.rewardValue) || 0);
  const description = String(loyaltyConfig?.rewardDescription || '').trim();

  if (rewardType === 'discount_fixed') {
    const discountAmount = roundMoney(Math.min(safeSubtotal, rewardValue));
    return {
      discountAmount,
      label: description || `Desconto de R$ ${rewardValue.toFixed(2).replace('.', ',')}`,
    };
  }

  if (rewardType === 'discount_percent') {
    const pct = Math.min(100, rewardValue);
    const discountAmount = roundMoney(Math.min(safeSubtotal, (safeSubtotal * pct) / 100));
    return {
      discountAmount,
      label: description || `${pct}% de desconto`,
    };
  }

  if (rewardType === 'free_product') {
    return {
      discountAmount: 0,
      label: description || 'Produto grátis (Fidelidade)',
    };
  }

  return {
    discountAmount: 0,
    label: description || 'Recompensa fidelidade',
  };
}

function applyEarnCalculation({ card = {}, loyaltyConfig = {}, orderTotal = 0, storeName = '' }) {
  const safeTotal = Math.max(0, Number(orderTotal) || 0);
  const minOrderValue = Math.max(0, Number(loyaltyConfig?.minOrderValue) || 0);

  const curStamps = Math.max(0, Number(card.stampsCount) || 0);
  const curPoints = Math.max(0, Number(card.pointsBalance) || 0);
  const curCycles = Math.max(0, Number(card.completedCycles) || 0);
  const curRewards = Math.max(0, Number(card.rewardsAvailable) || 0);
  const curOrders = Math.max(0, Number(card.totalOrdersCount) || 0);
  const curSpent = Math.max(0, Number(card.totalEligibleSpent) || 0);

  if (safeTotal < minOrderValue) {
    return {
      nextCard: {
        ...card,
        stampsCount: curStamps,
        pointsBalance: curPoints,
        completedCycles: curCycles,
        rewardsAvailable: curRewards,
        totalOrdersCount: curOrders,
        totalEligibleSpent: roundMoney(curSpent),
      },
      stampsDelta: 0,
      pointsDelta: 0,
      rewardsDelta: 0,
      alertMessage: '',
    };
  }

  const stampsGoal = Math.max(1, Math.floor(Number(loyaltyConfig?.stampsGoal) || 10));
  const reaisPerPoint = Math.max(0, Number(loyaltyConfig?.reaisPerPoint) || 0);
  const pointsDelta = reaisPerPoint > 0 ? Math.floor(safeTotal / reaisPerPoint) : 0;
  const stampsDelta = 1;

  const rawNextStamps = curStamps + stampsDelta;
  const displayStore = String(storeName || 'nossa loja').trim();
  const rewardDescription = String(loyaltyConfig?.rewardDescription || '').trim();

  let nextStamps = rawNextStamps;
  let nextCycles = curCycles;
  let nextRewards = curRewards;
  let rewardsDelta = 0;
  let alertMessage = '';

  if (rawNextStamps >= stampsGoal) {
    nextStamps = 0;
    nextCycles = curCycles + 1;
    nextRewards = curRewards + 1;
    rewardsDelta = 1;
    alertMessage = `Parabéns! Você completou ${stampsGoal} selos na ${displayStore} e ganhou: ${rewardDescription || 'uma recompensa'}!`;
  } else {
    alertMessage = `Você ganhou +1 selo na ${displayStore}! Agora você tem ${nextStamps}/${stampsGoal} selos.`;
  }

  return {
    nextCard: {
      ...card,
      stampsCount: nextStamps,
      pointsBalance: curPoints + pointsDelta,
      completedCycles: nextCycles,
      rewardsAvailable: nextRewards,
      totalOrdersCount: curOrders + 1,
      totalEligibleSpent: roundMoney(curSpent + safeTotal),
    },
    stampsDelta,
    pointsDelta,
    rewardsDelta,
    alertMessage,
  };
}

function buildNewCardDoc({
  enterpriseId,
  phoneDigits,
  customerName,
  hmacSecret,
  issuerId,
  nowIso,
}) {
  const cardCode = generateCardCode(enterpriseId, phoneDigits);
  const qrPayload = hmacSecret
    ? buildSignedQrPayload({ enterpriseId, phoneDigits, cardCode, hmacSecret })
    : '';

  return {
    phoneDigits,
    customerName: String(customerName || '').trim(),
    cardCode,
    qrPayload,
    stampsCount: 0,
    pointsBalance: 0,
    completedCycles: 0,
    rewardsAvailable: 0,
    rewardsRedeemed: 0,
    totalOrdersCount: 0,
    totalEligibleSpent: 0,
    lastMessage: '',
    lastUpdatedAt: nowIso,
    appleSerialNumber: null,
    appleWalletIssuedAt: null,
    googleObjectId: null,
    googleWalletIssuedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function patchMissingCardMetadata(existing, { enterpriseId, phoneDigits, customerName, hmacSecret }) {
  const patch = {};
  const cardCode = existing.cardCode || generateCardCode(enterpriseId, phoneDigits);
  if (!existing.cardCode) patch.cardCode = cardCode;

  if (!existing.qrPayload && hmacSecret) {
    patch.qrPayload = buildSignedQrPayload({ enterpriseId, phoneDigits, cardCode, hmacSecret });
  }
  if (!existing.customerName && customerName) {
    patch.customerName = String(customerName).trim();
  }
  return patch;
}

function buildBalanceAfter(card) {
  return {
    stampsCount: card.stampsCount,
    pointsBalance: card.pointsBalance,
    completedCycles: card.completedCycles,
    rewardsAvailable: card.rewardsAvailable,
  };
}

async function earnLoyaltyForOrder({
  db,
  enterpriseId,
  phoneDigits,
  customerName = '',
  sourceType = 'online',
  sourceId,
  orderTotal = 0,
  loyaltyConfig = {},
  storeName = '',
  hmacSecret = '',
  issuerId = '',
  actorUid = '',
}) {
  if (loyaltyConfig?.enabled !== true) {
    return { ok: true, skipped: true, reason: 'loyalty_disabled' };
  }

  const cleanPhone = normalizeBrPhoneDigits(phoneDigits);
  if (!cleanPhone) {
    return { ok: true, skipped: true, reason: 'invalid_phone' };
  }

  const minOrderValue = Math.max(0, Number(loyaltyConfig.minOrderValue) || 0);
  const safeTotal = Math.max(0, Number(orderTotal) || 0);
  if (safeTotal < minOrderValue) {
    return { ok: true, skipped: true, reason: 'below_min_order_value' };
  }

  const ledgerId = `${sourceType}_${sourceId}`;
  const cardRef = db.doc(`enterprises/${enterpriseId}/loyaltyCards/${cleanPhone}`);
  const ledgerRef = db.doc(`enterprises/${enterpriseId}/loyaltyLedger/${ledgerId}`);

  return db.runTransaction(async (tx) => {
    const [ledgerSnap, cardSnap] = await Promise.all([tx.get(ledgerRef), tx.get(cardRef)]);

    if (ledgerSnap.exists) {
      return {
        ok: true,
        alreadyProcessed: true,
        card: cardSnap.exists ? cardSnap.data() : null,
      };
    }

    const nowIso = new Date().toISOString();
    const baseCard = cardSnap.exists
      ? {
          ...cardSnap.data(),
          ...patchMissingCardMetadata(cardSnap.data(), {
            enterpriseId,
            phoneDigits: cleanPhone,
            customerName,
            hmacSecret,
            issuerId,
          }),
        }
      : buildNewCardDoc({
          enterpriseId,
          phoneDigits: cleanPhone,
          customerName,
          hmacSecret,
          issuerId,
          nowIso,
        });

    const calc = applyEarnCalculation({
      card: baseCard,
      loyaltyConfig,
      orderTotal: safeTotal,
      storeName,
    });

    const nextCard = {
      ...baseCard,
      ...calc.nextCard,
      customerName: String(customerName || baseCard.customerName || '').trim(),
      lastMessage: calc.alertMessage,
      lastUpdatedAt: nowIso,
      updatedAt: nowIso,
    };

    const stampsBefore = Math.max(0, Number(baseCard.stampsCount) || 0);
    const stampsGoalUsed = Math.max(1, Math.floor(Number(loyaltyConfig?.stampsGoal) || 10));

    const ledgerEntry = {
      phoneDigits: cleanPhone,
      type: 'earn',
      sourceType,
      sourceId: String(sourceId),
      orderTotal: roundMoney(safeTotal),
      stampsBefore,
      stampsGoalUsed,
      stampsDelta: calc.stampsDelta,
      pointsDelta: calc.pointsDelta,
      rewardsDelta: calc.rewardsDelta,
      balanceAfter: buildBalanceAfter(nextCard),
      actorUid: String(actorUid || ''),
      createdAt: nowIso,
    };

    tx.set(cardRef, nextCard);
    tx.set(ledgerRef, ledgerEntry);

    return {
      ok: true,
      card: nextCard,
      ledgerEntry,
      alertMessage: calc.alertMessage,
    };
  });
}

async function redeemLoyaltyReward({
  db,
  enterpriseId,
  phoneDigits,
  sourceType = 'online',
  sourceId,
  loyaltyConfig = {},
  storeName = '',
  actorUid = '',
}) {
  const cleanPhone = normalizeBrPhoneDigits(phoneDigits);
  if (!cleanPhone) {
    return { ok: false, reason: 'invalid_phone' };
  }

  const ledgerId = `redeem_${sourceType}_${sourceId}`;
  const cardRef = db.doc(`enterprises/${enterpriseId}/loyaltyCards/${cleanPhone}`);
  const ledgerRef = db.doc(`enterprises/${enterpriseId}/loyaltyLedger/${ledgerId}`);

  return db.runTransaction(async (tx) => {
    const [ledgerSnap, cardSnap] = await Promise.all([tx.get(ledgerRef), tx.get(cardRef)]);

    if (ledgerSnap.exists) {
      return {
        ok: true,
        alreadyProcessed: true,
        card: cardSnap.exists ? cardSnap.data() : null,
      };
    }

    if (!cardSnap.exists) {
      return { ok: false, reason: 'no_reward_available' };
    }

    const currentCard = cardSnap.data() || {};
    const curRewards = Math.max(0, Number(currentCard.rewardsAvailable) || 0);
    if (curRewards < 1) {
      return { ok: false, reason: 'no_reward_available' };
    }

    const nowIso = new Date().toISOString();
    const displayStore = String(storeName || 'nossa loja').trim();
    const rewardLabel = String(loyaltyConfig?.rewardDescription || 'sua recompensa').trim();
    const nextRewards = curRewards - 1;
    const nextRedeemed = Math.max(0, Number(currentCard.rewardsRedeemed) || 0) + 1;
    const alertMessage = `Recompensa (${rewardLabel}) resgatada na ${displayStore}!`;

    const nextCard = {
      ...currentCard,
      rewardsAvailable: nextRewards,
      rewardsRedeemed: nextRedeemed,
      lastMessage: alertMessage,
      lastUpdatedAt: nowIso,
      updatedAt: nowIso,
    };

    const ledgerEntry = {
      phoneDigits: cleanPhone,
      type: 'redeem',
      sourceType,
      sourceId: String(sourceId),
      orderTotal: 0,
      stampsDelta: 0,
      pointsDelta: 0,
      rewardsDelta: -1,
      balanceAfter: buildBalanceAfter(nextCard),
      actorUid: String(actorUid || ''),
      createdAt: nowIso,
    };

    tx.set(cardRef, nextCard);
    tx.set(ledgerRef, ledgerEntry);

    return {
      ok: true,
      card: nextCard,
      ledgerEntry,
      alertMessage,
    };
  });
}

async function reverseLoyaltyForOrder({
  db,
  enterpriseId,
  phoneDigits,
  sourceType = 'online',
  sourceId,
  storeName = '',
  actorUid = '',
}) {
  const cleanPhone = normalizeBrPhoneDigits(phoneDigits);
  if (!cleanPhone) {
    return { ok: true, skipped: true, reason: 'invalid_phone' };
  }

  const earnLedgerId = `${sourceType}_${sourceId}`;
  const reversalLedgerId = `reversal_${sourceType}_${sourceId}`;
  const cardRef = db.doc(`enterprises/${enterpriseId}/loyaltyCards/${cleanPhone}`);
  const earnRef = db.doc(`enterprises/${enterpriseId}/loyaltyLedger/${earnLedgerId}`);
  const reversalRef = db.doc(`enterprises/${enterpriseId}/loyaltyLedger/${reversalLedgerId}`);

  return db.runTransaction(async (tx) => {
    const [reversalSnap, earnSnap, cardSnap] = await Promise.all([
      tx.get(reversalRef),
      tx.get(earnRef),
      tx.get(cardRef),
    ]);

    if (reversalSnap.exists) {
      return {
        ok: true,
        alreadyProcessed: true,
        card: cardSnap.exists ? cardSnap.data() : null,
      };
    }

    if (!earnSnap.exists) {
      return { ok: true, skipped: true, reason: 'earn_not_found' };
    }

    if (!cardSnap.exists) {
      return { ok: true, skipped: true, reason: 'card_not_found' };
    }

    const earn = earnSnap.data() || {};
    const currentCard = cardSnap.data() || {};
    const nowIso = new Date().toISOString();
    const displayStore = String(storeName || 'nossa loja').trim();

    const stampsToReverse = Math.max(0, Number(earn.stampsDelta) || 0);
    const pointsToReverse = Math.max(0, Number(earn.pointsDelta) || 0);
    const rewardsToReverse = Math.max(0, Number(earn.rewardsDelta) || 0);
    const orderTotalToReverse = Math.max(0, Number(earn.orderTotal) || 0);
    const curStamps = Math.max(0, Number(currentCard.stampsCount) || 0);

    let nextStamps = Math.max(0, curStamps - stampsToReverse);
    if (rewardsToReverse > 0) {
      if (curStamps === 0 && typeof earn.stampsBefore === 'number' && Number.isFinite(earn.stampsBefore)) {
        nextStamps = Math.max(0, earn.stampsBefore);
      } else if (typeof earn.stampsGoalUsed === 'number' && earn.stampsGoalUsed > 0) {
        nextStamps = Math.max(0, curStamps + earn.stampsGoalUsed * rewardsToReverse - stampsToReverse);
      }
    }

    const nextCard = {
      ...currentCard,
      stampsCount: nextStamps,
      pointsBalance: Math.max(0, (Number(currentCard.pointsBalance) || 0) - pointsToReverse),
      rewardsAvailable: Math.max(0, (Number(currentCard.rewardsAvailable) || 0) - rewardsToReverse),
      completedCycles: Math.max(0, (Number(currentCard.completedCycles) || 0) - rewardsToReverse),
      totalOrdersCount: Math.max(0, (Number(currentCard.totalOrdersCount) || 0) - 1),
      totalEligibleSpent: roundMoney(
        Math.max(0, (Number(currentCard.totalEligibleSpent) || 0) - orderTotalToReverse)
      ),
      lastMessage: `Lançamento estornado na ${displayStore}.`,
      lastUpdatedAt: nowIso,
      updatedAt: nowIso,
    };

    const ledgerEntry = {
      phoneDigits: cleanPhone,
      type: 'reversal',
      sourceType,
      sourceId: String(sourceId),
      orderTotal: -roundMoney(orderTotalToReverse),
      stampsDelta: -stampsToReverse,
      pointsDelta: -pointsToReverse,
      rewardsDelta: -rewardsToReverse,
      balanceAfter: buildBalanceAfter(nextCard),
      actorUid: String(actorUid || ''),
      createdAt: nowIso,
    };

    tx.set(cardRef, nextCard);
    tx.set(reversalRef, ledgerEntry);

    return {
      ok: true,
      card: nextCard,
      ledgerEntry,
      alertMessage: nextCard.lastMessage,
    };
  });
}

async function ensureOrBackfillLoyaltyCard({
  db,
  enterpriseId,
  phoneDigits,
  customerName = '',
  loyaltyConfig = {},
  storeName = '',
  hmacSecret = '',
  issuerId = '',
}) {
  const cleanPhone = normalizeBrPhoneDigits(phoneDigits);
  if (!cleanPhone) {
    throw new Error('Invalid phoneDigits for loyalty card');
  }

  const cardRef = db.doc(`enterprises/${enterpriseId}/loyaltyCards/${cleanPhone}`);
  const existingSnap = await cardRef.get();
  if (existingSnap.exists) {
    const existing = existingSnap.data() || {};
    const patch = patchMissingCardMetadata(existing, {
      enterpriseId,
      phoneDigits: cleanPhone,
      customerName,
      hmacSecret,
      issuerId,
    });
    if (Object.keys(patch).length > 0) {
      patch.updatedAt = new Date().toISOString();
      await cardRef.set(patch, { merge: true });
      return { ...existing, ...patch };
    }
    return existing;
  }

  // Read historical eligible onlineOrders before entering the transaction
  const ordersSnap = await db
    .collection(`enterprises/${enterpriseId}/onlineOrders`)
    .where('customerPhoneDigits', '==', cleanPhone)
    .get();

  const eligibleOrders = ordersSnap.docs
    .map((doc) => ({ id: doc.id, ...(doc.data() || {}) }))
    .filter((order) => ELIGIBLE_ORDER_STATUSES.has(String(order.status || '')))
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

  const backfillRef = db.doc(
    `enterprises/${enterpriseId}/loyaltyLedger/backfill_initial_${cleanPhone}`
  );

  return db.runTransaction(async (tx) => {
    const orderLedgerRefs = eligibleOrders.map((order) =>
      db.doc(`enterprises/${enterpriseId}/loyaltyLedger/online_order_${order.id}`)
    );
    const [cardSnap, backfillSnap, ...orderLedgerSnaps] = await Promise.all([
      tx.get(cardRef),
      tx.get(backfillRef),
      ...orderLedgerRefs.map((ref) => tx.get(ref)),
    ]);

    if (cardSnap.exists) {
      const existing = cardSnap.data() || {};
      const patch = patchMissingCardMetadata(existing, {
        enterpriseId,
        phoneDigits: cleanPhone,
        customerName,
        hmacSecret,
        issuerId,
      });
      if (Object.keys(patch).length > 0) {
        patch.updatedAt = new Date().toISOString();
        const updated = { ...existing, ...patch };
        tx.set(cardRef, updated);
        return updated;
      }
      return existing;
    }

    const nowIso = new Date().toISOString();
    let card = buildNewCardDoc({
      enterpriseId,
      phoneDigits: cleanPhone,
      customerName,
      hmacSecret,
      issuerId,
      nowIso,
    });

    let totalStampsDelta = 0;
    let totalPointsDelta = 0;
    let totalRewardsDelta = 0;
    const stampsGoalUsed = Math.max(1, Math.floor(Number(loyaltyConfig?.stampsGoal) || 10));
    const perOrderLedgerWrites = [];

    for (let i = 0; i < eligibleOrders.length; i += 1) {
      const order = eligibleOrders[i];
      const existingOrderLedgerSnap = orderLedgerSnaps[i];
      if (existingOrderLedgerSnap && existingOrderLedgerSnap.exists) {
        continue;
      }
      const stampsBefore = Math.max(0, Number(card.stampsCount) || 0);
      const calc = applyEarnCalculation({
        card,
        loyaltyConfig,
        orderTotal: Number(order.total) || 0,
        storeName,
      });
      if (calc.stampsDelta > 0) {
        card = { ...card, ...calc.nextCard };
        totalStampsDelta += calc.stampsDelta;
        totalPointsDelta += calc.pointsDelta;
        totalRewardsDelta += calc.rewardsDelta;
        perOrderLedgerWrites.push({
          ref: orderLedgerRefs[i],
          data: {
            phoneDigits: cleanPhone,
            type: 'earn',
            sourceType: 'online_order',
            sourceId: String(order.id),
            orderTotal: roundMoney(Number(order.total) || 0),
            stampsBefore,
            stampsGoalUsed,
            stampsDelta: calc.stampsDelta,
            pointsDelta: calc.pointsDelta,
            rewardsDelta: calc.rewardsDelta,
            balanceAfter: buildBalanceAfter(card),
            actorUid: 'system_backfill',
            createdAt: nowIso,
          },
        });
      }
    }

    card.lastUpdatedAt = nowIso;
    card.updatedAt = nowIso;

    tx.set(cardRef, card);
    for (const write of perOrderLedgerWrites) {
      tx.set(write.ref, write.data);
    }
    if (!backfillSnap.exists) {
      tx.set(backfillRef, {
        phoneDigits: cleanPhone,
        type: 'backfill',
        sourceType: 'backfill',
        sourceId: 'backfill_initial',
        orderTotal: card.totalEligibleSpent,
        stampsDelta: totalStampsDelta,
        pointsDelta: totalPointsDelta,
        rewardsDelta: totalRewardsDelta,
        balanceAfter: buildBalanceAfter(card),
        actorUid: 'system',
        createdAt: nowIso,
      });
    }

    return card;
  });
}

async function addManualLoyaltyStamp({
  db,
  enterpriseId,
  phoneDigits,
  customerName = '',
  loyaltyConfig = {},
  storeName = '',
  hmacSecret = '',
  issuerId = '',
  actorUid = '',
}) {
  const cleanPhone = normalizeBrPhoneDigits(phoneDigits);
  if (!cleanPhone) {
    return { ok: false, reason: 'invalid_phone' };
  }

  const cardRef = db.doc(`enterprises/${enterpriseId}/loyaltyCards/${cleanPhone}`);
  const ledgerId = `manual_stamp_${cleanPhone}_${Date.now()}`;
  const ledgerRef = db.doc(`enterprises/${enterpriseId}/loyaltyLedger/${ledgerId}`);

  const nowIso = new Date().toISOString();
  const stampsGoalUsed = Math.max(1, Math.floor(Number(loyaltyConfig?.stampsGoal) || 10));
  const expirationDays =
    Number(loyaltyConfig?.stampsExpirationDays) > 0
      ? Number(loyaltyConfig?.stampsExpirationDays)
      : DEFAULT_STAMPS_EXPIRATION_DAYS;
  const storeDisplay = String(storeName || 'nossa loja').trim();

  return db.runTransaction(async (tx) => {
    const [cardSnap, ledgerSnap] = await Promise.all([tx.get(cardRef), tx.get(ledgerRef)]);

    if (ledgerSnap.exists) {
      return { ok: true, alreadyProcessed: true, card: cardSnap.exists ? cardSnap.data() : null };
    }

    let card = null;
    if (cardSnap.exists) {
      card = {
        ...cardSnap.data(),
        ...patchMissingCardMetadata(cardSnap.data(), {
          enterpriseId,
          phoneDigits: cleanPhone,
          customerName,
          hmacSecret,
        }),
      };
    } else {
      card = buildNewCardDoc({
        enterpriseId,
        phoneDigits: cleanPhone,
        customerName,
        hmacSecret,
        issuerId,
        nowIso,
      });
    }

    const curStamps = Math.max(0, Number(card.stampsCount) || 0);
    const curRewards = Math.max(0, Number(card.rewardsAvailable) || 0);
    const curCycles = Math.max(0, Number(card.completedCycles) || 0);

    let nextStamps = curStamps + 1;
    let nextRewards = curRewards;
    let nextCycles = curCycles;
    let rewardsDelta = 0;
    let stampsExpiresAt = card.stampsExpiresAt || null;
    let alertMessage = '';

    if (nextStamps >= stampsGoalUsed) {
      nextStamps = 0;
      nextCycles = curCycles + 1;
      nextRewards = curRewards + 1;
      rewardsDelta = 1;
      stampsExpiresAt = null;
      alertMessage = `Parabéns! Ciclo de selos completado na ${storeDisplay}! Você ganhou: ${String(loyaltyConfig?.rewardDescription || 'uma recompensa')}.`;
    } else {
      stampsExpiresAt = addDaysIso(nowIso, expirationDays);
      alertMessage = `Selo adicionado na ${storeDisplay}! Agora o cliente tem ${nextStamps}/${stampsGoalUsed} selos.`;
    }

    const nextCard = {
      ...card,
      stampsCount: nextStamps,
      completedCycles: nextCycles,
      rewardsAvailable: nextRewards,
      stampsExpiresAt,
      lastMessage: alertMessage,
      lastUpdatedAt: nowIso,
      updatedAt: nowIso,
      customerName: String(customerName || card.customerName || '').trim(),
    };

    const ledgerEntry = {
      phoneDigits: cleanPhone,
      type: 'manual',
      sourceType: 'manual',
      sourceId: ledgerId,
      orderTotal: 0,
      stampsDelta: 1,
      pointsDelta: 0,
      rewardsDelta,
      balanceAfter: buildBalanceAfter(nextCard),
      actorUid: String(actorUid || ''),
      createdAt: nowIso,
    };

    tx.set(cardRef, nextCard);
    tx.set(ledgerRef, ledgerEntry);

    return { ok: true, card: nextCard, ledgerEntry, alertMessage };
  });
}

module.exports = {
  ELIGIBLE_ORDER_STATUSES,
  generateCardCode,
  buildSignedQrPayload,
  verifySignedQrPayload,
  computeLoyaltyRewardDiscount,
  applyEarnCalculation,
  earnLoyaltyForOrder,
  redeemLoyaltyReward,
  reverseLoyaltyForOrder,
  ensureOrBackfillLoyaltyCard,
  addManualLoyaltyStamp,
};
