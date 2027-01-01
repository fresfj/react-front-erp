const crypto = require('crypto');

const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('firebase-admin/firestore');

const {
  formatCurrencyBrl,
  formatOrderItemsText,
  dispatchEnterpriseWhatsappEvent,
} = require('./whatsapp/whatsapp-service');
const { recordOrderPlacedTelemetry } = require('./storefront-telemetry');
const {
  sendKitchenReadyPush,
  sendTableAlertPush,
  shouldSendKitchenReadyPush,
} = require('./table-alerts');
const {
  sanitizeAiDiscoveryFlags,
  computeEffectiveProductPrice,
  buildPublicStoreIndexSummary,
  buildStoreMenuJsonLd,
  phoneDigits: domainPhoneDigits,
  normalizeNationalPhone,
  isCompleteTablePhone,
  phonesMatch: domainPhonesMatch,
  hashClaimToken,
  matchPublicTableSession,
  listClaimableSessions,
  evaluateClaimAttempt,
  evaluateTableFulfillmentTransition,
  matchTableSessionForQrOrder,
} = require('./online-orders-domain');
const { normalizeBrPhoneDigits } = require('./mcp/mcp-auth-otp');
const {
  earnLoyaltyForOrder,
  redeemLoyaltyReward,
  reverseLoyaltyForOrder,
  computeLoyaltyRewardDiscount,
} = require('./wallet/loyalty-ledger');
const { loadPlatformWalletSecrets } = require('./wallet/wallet-secrets');

// ----------------------------------------------------------------------

let _firestore;

function db() {
  if (!_firestore) {
    _firestore = getFirestore();
    try {
      _firestore.settings({ ignoreUndefinedProperties: true });
    } catch {
      // already initialized
    }
  }
  return _firestore;
}

function nowIso() {
  return new Date().toISOString();
}

function roundMoney(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function optStr(val) {
  if (val == null || val === '') return undefined;
  return String(val);
}

function normalizeAreaTextServer(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeFirstName(value) {
  const withoutTable = String(value ?? '').replace(/^mesa\s+\S+\s*[·•-]\s*/i, '').trim();
  const clean = normalizeAreaTextServer(withoutTable);
  return clean.split(' ')[0] || '';
}

function calculateHaversineKmServer(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

function sanitizeDeliveryArea(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const mode = raw.mode === 'radius' || raw.mode === 'neighborhood' ? raw.mode : 'fixed';
  const radiusTiers = Array.isArray(raw.radiusTiers)
    ? raw.radiusTiers
        .filter((t) => t && typeof t === 'object')
        .slice(0, 20)
        .map((t, idx) => ({
          id: String(t.id || `tier-${idx + 1}`),
          maxKm: Math.max(0.1, Number(t.maxKm || 0)),
          fee: Math.max(0, roundMoney(Number(t.fee || 0))),
          estimatedMinutes: Math.max(1, Math.round(Number(t.estimatedMinutes || 35))),
          active: t.active !== false,
          color: t.color ? String(t.color).slice(0, 24) : undefined,
        }))
    : [];
  const neighborhoods = Array.isArray(raw.neighborhoods)
    ? raw.neighborhoods
        .filter((n) => n && typeof n === 'object' && String(n.name || '').trim() !== '')
        .slice(0, 200)
        .map((n, idx) => ({
          id: String(n.id || `nb-${idx + 1}`),
          name: String(n.name || '').trim().slice(0, 120),
          city: n.city ? String(n.city).trim().slice(0, 120) : undefined,
          fee: Math.max(0, roundMoney(Number(n.fee || 0))),
          estimatedMinutes: Math.max(1, Math.round(Number(n.estimatedMinutes || 35))),
          active: n.active !== false,
        }))
    : [];
  const out = {
    mode,
    distanceFactor:
      typeof raw.distanceFactor === 'number' && Number.isFinite(raw.distanceFactor) && raw.distanceFactor >= 1
        ? raw.distanceFactor
        : 1.25,
    radiusTiers,
    neighborhoods,
    blockOutsideArea: raw.blockOutsideArea !== false,
  };
  if (typeof raw.originLat === 'number' && Number.isFinite(raw.originLat)) {
    out.originLat = raw.originLat;
  }
  if (typeof raw.originLng === 'number' && Number.isFinite(raw.originLng)) {
    out.originLng = raw.originLng;
  }
  if (raw.originLabel) {
    out.originLabel = String(raw.originLabel).trim().slice(0, 240);
  }
  return out;
}

const DEFAULT_WALLET_CARD_COLOR = '#00A76F';
const WALLET_HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function sanitizeLoyaltyConfig(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      enabled: false,
      stampsGoal: 10,
      reaisPerPoint: 10,
      minOrderValue: 0,
      rewardType: 'discount_fixed',
      rewardValue: 0,
      walletPassEnabled: true,
      walletCardColor: DEFAULT_WALLET_CARD_COLOR,
      walletProximityMessage: '',
    };
  }
  const allowedTypes = ['discount_fixed', 'discount_percent', 'free_product'];
  const rewardType = allowedTypes.includes(raw.rewardType) ? raw.rewardType : 'discount_fixed';
  const stampsGoal = Math.min(20, Math.max(2, Math.round(Number(raw.stampsGoal) || 10)));
  const reaisPerPoint = Math.max(1, Number(raw.reaisPerPoint) || 10);
  const minOrderValue = Math.max(0, roundMoney(Number(raw.minOrderValue) || 0));
  const rewardValue = Math.max(0, roundMoney(Number(raw.rewardValue) || 0));
  const rewardDescription =
    raw.rewardDescription != null ? String(raw.rewardDescription).trim().slice(0, 240) : '';
  const walletPassEnabled = raw.walletPassEnabled !== false;
  const rawColor = typeof raw.walletCardColor === 'string' ? raw.walletCardColor.trim() : '';
  const walletCardColor = WALLET_HEX_COLOR_RE.test(rawColor) ? rawColor : DEFAULT_WALLET_CARD_COLOR;
  const walletProximityMessage =
    raw.walletProximityMessage != null
      ? String(raw.walletProximityMessage).trim().slice(0, 120)
      : '';
  const out = {
    enabled: raw.enabled === true,
    stampsGoal,
    reaisPerPoint,
    minOrderValue,
    rewardType,
    rewardValue,
    walletPassEnabled,
    walletCardColor,
    walletProximityMessage,
  };
  if (rewardDescription) {
    out.rewardDescription = rewardDescription;
  }
  return out;
}

// Optional wallet push sync hook (wired cleanly by wallet-provider in Task 6).
let _walletPassSyncHook = null;

function setWalletPassSyncHook(fn) {
  _walletPassSyncHook = typeof fn === 'function' ? fn : null;
}

async function notifyWalletPassSync({
  firestore,
  enterpriseId,
  enterprise,
  card,
  alertMessage,
  onCardSynced,
}) {
  const hook = typeof onCardSynced === 'function' ? onCardSynced : _walletPassSyncHook;
  if (!hook || !card) return;
  try {
    await hook({
      db: firestore,
      enterpriseId,
      enterprise,
      card,
      alertMessage: alertMessage || '',
    });
  } catch (syncErr) {
    console.warn('wallet pass sync skipped:', syncErr?.message || syncErr);
  }
}

async function processLoyaltyOnOrderAccept({
  firestore = db(),
  enterpriseId,
  enterprise,
  orderId,
  order,
  actorUid = '',
  onCardSynced = null,
}) {
  try {
    const storeConfig = enterprise?.onlineStore || {};
    const loyaltyConfig = sanitizeLoyaltyConfig(storeConfig.loyalty);
    const rawPhone = order?.customerPhoneDigits || order?.customerPhone || '';
    if (loyaltyConfig.enabled !== true) {
      return { ok: true, skipped: true, reason: 'loyalty_disabled' };
    }
    if (!rawPhone) {
      return { ok: true, skipped: true, reason: 'missing_phone' };
    }

    const secrets = await loadPlatformWalletSecrets(firestore);
    const storeName = String(
      storeConfig.storeName || enterprise?.tradeName || enterprise?.name || ''
    ).trim();

    const result = await earnLoyaltyForOrder({
      db: firestore,
      enterpriseId,
      phoneDigits: rawPhone,
      customerName: order?.customerName || '',
      sourceType: 'online_order',
      sourceId: orderId,
      orderTotal: Number(order?.total || 0),
      loyaltyConfig,
      storeName,
      hmacSecret: secrets.qrHmacSecret,
      issuerId: secrets.google?.issuerId || '',
      actorUid,
    });

    if (result?.ok && !result.skipped && !result.alreadyProcessed && result.card) {
      await notifyWalletPassSync({
        firestore,
        enterpriseId,
        enterprise,
        card: result.card,
        alertMessage: result.alertMessage,
        onCardSynced,
      });
    }

    return result;
  } catch (err) {
    console.error('processLoyaltyOnOrderAccept failed:', err?.message || err);
    return { ok: false, error: err?.message || String(err) };
  }
}

async function processLoyaltyOnOrderReject({
  firestore = db(),
  enterpriseId,
  enterprise,
  orderId,
  order,
  actorUid = '',
  onCardSynced = null,
}) {
  try {
    const rawPhone = order?.customerPhoneDigits || order?.customerPhone || '';
    if (!rawPhone) {
      return { ok: true, skipped: true, reason: 'missing_phone' };
    }

    const storeConfig = enterprise?.onlineStore || {};
    const storeName = String(
      storeConfig.storeName || enterprise?.tradeName || enterprise?.name || ''
    ).trim();

    const result = await reverseLoyaltyForOrder({
      db: firestore,
      enterpriseId,
      phoneDigits: rawPhone,
      sourceType: 'online_order',
      sourceId: orderId,
      storeName,
      actorUid,
    });

    if (result?.ok && !result.skipped && !result.alreadyProcessed && result.card) {
      await notifyWalletPassSync({
        firestore,
        enterpriseId,
        enterprise,
        card: result.card,
        alertMessage: result.alertMessage,
        onCardSynced,
      });
    }

    let rollbackResult = null;
    let shouldRollbackRedemption = order?.loyaltyRewardRedeemed === true;
    if (!shouldRollbackRedemption && orderId) {
      const redeemSnap = await firestore
        .doc(`enterprises/${enterpriseId}/loyaltyLedger/redeem_online_order_${orderId}`)
        .get();
      shouldRollbackRedemption = Boolean(redeemSnap && redeemSnap.exists);
    }

    if (shouldRollbackRedemption) {
      rollbackResult = await rollbackOnlineOrderLoyaltyRedemption({
        firestore,
        enterpriseId,
        phoneDigits: rawPhone,
        orderId,
        storeName,
        actorUid,
      });

      if (rollbackResult?.restored && rollbackResult.card) {
        await notifyWalletPassSync({
          firestore,
          enterpriseId,
          enterprise,
          card: rollbackResult.card,
          alertMessage: rollbackResult.alertMessage,
          onCardSynced,
        });
      }
    }

    return {
      ...result,
      rewardRestored: Boolean(rollbackResult?.restored),
      redemptionRollback: rollbackResult,
      card: rollbackResult?.card || result?.card || null,
    };
  } catch (err) {
    console.error('processLoyaltyOnOrderReject failed:', err?.message || err);
    return { ok: false, error: err?.message || String(err) };
  }
}

async function resolveOnlineOrderLoyaltyRedemption({
  firestore = db(),
  enterpriseId,
  enterprise,
  orderId,
  customerPhone,
  subtotal,
  redeemRequested = false,
  auth = null,
  verifiedCustomerPhoneDigits = '',
}) {
  if (redeemRequested !== true) {
    return {
      redeemed: false,
      loyaltyDiscount: 0,
      loyaltyRewardLabel: '',
      card: null,
      alertMessage: '',
      phoneDigits: '',
    };
  }

  const orderPhoneDigits = normalizeBrPhoneDigits(customerPhone);
  const verifiedFromOption = normalizeBrPhoneDigits(verifiedCustomerPhoneDigits);
  const verifiedFromAuth = normalizeBrPhoneDigits(auth?.token?.phone_number || '');
  const verifiedPhone = verifiedFromOption || verifiedFromAuth;

  if (!orderPhoneDigits || !verifiedPhone || verifiedPhone !== orderPhoneDigits) {
    throw new HttpsError(
      'permission-denied',
      'Autentique seu telefone para resgatar a recompensa de fidelidade.'
    );
  }

  const storeConfig = enterprise?.onlineStore || {};
  const loyaltyConfig = sanitizeLoyaltyConfig(storeConfig.loyalty);
  if (loyaltyConfig.enabled !== true) {
    throw new HttpsError(
      'failed-precondition',
      'O programa de fidelidade não está ativo nesta loja.'
    );
  }

  const { discountAmount, label } = computeLoyaltyRewardDiscount(loyaltyConfig, subtotal);
  const storeName = String(
    storeConfig.storeName || enterprise?.tradeName || enterprise?.name || ''
  ).trim();
  const actorUid = String(auth?.uid || '');

  const redeemResult = await redeemLoyaltyReward({
    db: firestore,
    enterpriseId,
    phoneDigits: orderPhoneDigits,
    sourceType: 'online_order',
    sourceId: orderId,
    loyaltyConfig,
    storeName,
    actorUid,
  });

  if (!redeemResult.ok) {
    if (redeemResult.reason === 'no_reward_available') {
      throw new HttpsError(
        'failed-precondition',
        'Você não possui recompensa de fidelidade disponível no momento.'
      );
    }
    throw new HttpsError(
      'failed-precondition',
      'Não foi possível resgatar a recompensa de fidelidade.'
    );
  }

  return {
    redeemed: true,
    loyaltyDiscount: roundMoney(discountAmount),
    loyaltyRewardLabel: label,
    card: redeemResult.card || null,
    alertMessage: redeemResult.alertMessage || '',
    phoneDigits: orderPhoneDigits,
  };
}

function normalizeCustomerPhone(value) {
  return normalizeBrPhoneDigits(value) || String(value || '').replace(/\D/g, '');
}

async function findCustomerDocByPhone(firestore, enterpriseId, phoneDigits) {
  const customersRef = firestore.collection(`enterprises/${enterpriseId}/customers`);
  const exactSnap = await customersRef.where('phone', '==', phoneDigits).limit(1).get();
  if (!exactSnap.empty) return exactSnap.docs[0];

  const allSnap = await customersRef.get();
  return (
    allSnap.docs.find((docSnap) => normalizeCustomerPhone(docSnap.data()?.phone) === phoneDigits) ||
    null
  );
}

async function findOrCreateCustomerFromOrder(firestore, enterpriseId, order) {
  const phoneDigits = normalizeCustomerPhone(order.customerPhoneDigits || order.customerPhone);
  if (!phoneDigits || phoneDigits.length < 10) {
    return { customerId: null, created: false, reason: 'invalid_phone' };
  }

  const existing = await findCustomerDocByPhone(firestore, enterpriseId, phoneDigits);
  if (existing) {
    const existingData = existing.data() || {};
    const existingPhone = normalizeCustomerPhone(existingData.phone);
    const missingAddress = !(
      existingData.zipCode ||
      existingData.address ||
      existingData.addressNumber ||
      existingData.neighborhood ||
      existingData.city
    );
    if (missingAddress || existingPhone.length < 10) {
      const patch = {
        phone: existingPhone.length >= 10 ? undefined : phoneDigits,
        zipCode: String(order.customerAddressFields?.cep || '').replace(/\D/g, '') || undefined,
        address:
          String(order.customerAddressFields?.street || order.customerAddress || '').trim() ||
          undefined,
        addressNumber: String(order.customerAddressFields?.number || '').trim() || undefined,
        complement: String(order.customerAddressFields?.complement || '').trim() || undefined,
        neighborhood: String(order.customerAddressFields?.neighborhood || '').trim() || undefined,
        city: String(order.customerAddressFields?.city || '').trim() || undefined,
        state: String(order.customerAddressFields?.state || '').trim() || undefined,
        updatedAt: new Date().toISOString(),
      };
      Object.keys(patch).forEach((k) => {
        if (patch[k] === null || patch[k] === undefined || patch[k] === '') delete patch[k];
      });
      if (Object.keys(patch).length > 1) {
        await existing.ref.update(patch);
      }
    }
    return { customerId: existing.id, created: false, reason: 'existing' };
  }

  const timestamp = new Date().toISOString();
  const customerRef = firestore.collection(`enterprises/${enterpriseId}/customers`).doc();
  const customerPayload = {
    name: String(order.customerName || '').trim() || 'Cliente',
    phone: phoneDigits,
    zipCode: String(order.customerAddressFields?.cep || ''),
    address: String(order.customerAddressFields?.street || order.customerAddress || '').trim() || undefined,
    addressNumber: String(order.customerAddressFields?.number || '').trim() || undefined,
    complement: String(order.customerAddressFields?.complement || '').trim() || undefined,
    neighborhood: String(order.customerAddressFields?.neighborhood || '').trim() || undefined,
    city: String(order.customerAddressFields?.city || '').trim() || undefined,
    state: String(order.customerAddressFields?.state || '').trim() || undefined,
    creditLimit: 0,
    currentDebt: 0,
    notes: undefined,
    active: true,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  Object.keys(customerPayload).forEach((k) => {
    if (customerPayload[k] === null || customerPayload[k] === undefined) delete customerPayload[k];
  });

  await customerRef.set(customerPayload);
  return { customerId: customerRef.id, created: true, reason: 'created' };
}

async function rollbackOnlineOrderLoyaltyRedemption({
  firestore = db(),
  enterpriseId,
  phoneDigits,
  orderId,
  storeName = '',
  actorUid = '',
}) {
  const cleanPhone = normalizeBrPhoneDigits(phoneDigits);
  if (!cleanPhone || !orderId) {
    return { ok: true, restored: false, reason: 'invalid_params', card: null };
  }
  const redeemRef = firestore.doc(
    `enterprises/${enterpriseId}/loyaltyLedger/redeem_online_order_${orderId}`
  );
  const rollbackRef = firestore.doc(
    `enterprises/${enterpriseId}/loyaltyLedger/rollback_redeem_online_order_${orderId}`
  );
  const cardRef = firestore.doc(`enterprises/${enterpriseId}/loyaltyCards/${cleanPhone}`);

  try {
    return await firestore.runTransaction(async (tx) => {
      const [rollbackSnap, redeemSnap, cardSnap] = await Promise.all([
        tx.get(rollbackRef),
        tx.get(redeemRef),
        tx.get(cardRef),
      ]);
      if (rollbackSnap.exists) {
        return {
          ok: true,
          restored: false,
          alreadyProcessed: true,
          card: cardSnap.exists ? cardSnap.data() : null,
        };
      }
      if (!redeemSnap.exists || !cardSnap.exists) {
        return {
          ok: true,
          restored: false,
          reason: !redeemSnap.exists ? 'redeem_not_found' : 'card_not_found',
          card: cardSnap.exists ? cardSnap.data() : null,
        };
      }

      const currentCard = cardSnap.data() || {};
      const ts = nowIso();
      const displayStore = String(storeName || 'nossa loja').trim();
      const alertMessage = `Recompensa estornada na ${displayStore}.`;
      const nextCard = {
        ...currentCard,
        rewardsAvailable: Math.max(0, Number(currentCard.rewardsAvailable) || 0) + 1,
        rewardsRedeemed: Math.max(0, (Number(currentCard.rewardsRedeemed) || 0) - 1),
        lastMessage: alertMessage,
        lastUpdatedAt: ts,
        updatedAt: ts,
      };
      tx.set(cardRef, nextCard);
      tx.set(rollbackRef, {
        phoneDigits: cleanPhone,
        type: 'reversal',
        sourceType: 'online_order',
        sourceId: String(orderId),
        orderTotal: 0,
        stampsDelta: 0,
        pointsDelta: 0,
        rewardsDelta: 1,
        balanceAfter: {
          stampsCount: nextCard.stampsCount,
          pointsBalance: nextCard.pointsBalance,
          completedCycles: nextCard.completedCycles,
          rewardsAvailable: nextCard.rewardsAvailable,
        },
        actorUid: String(actorUid || ''),
        createdAt: ts,
      });

      return {
        ok: true,
        restored: true,
        card: nextCard,
        alertMessage,
      };
    });
  } catch (rollbackErr) {
    console.error('rollbackOnlineOrderLoyaltyRedemption failed:', rollbackErr?.message || rollbackErr);
    return { ok: false, restored: false, error: rollbackErr?.message || String(rollbackErr), card: null };
  }
}

function resolveDeliveryQuoteServer(area, fallbackFee, addrFields) {
  const safeFallback = Math.max(0, roundMoney(Number(fallbackFee || 0)));
  if (!area || area.mode === 'fixed') {
    return { deliverable: true, fee: safeFallback, distanceKm: undefined };
  }
  if (area.mode === 'radius') {
    const hasOrigin =
      typeof area.originLat === 'number' &&
      Number.isFinite(area.originLat) &&
      typeof area.originLng === 'number' &&
      Number.isFinite(area.originLng);
    if (!hasOrigin) {
      return { deliverable: !area.blockOutsideArea, fee: safeFallback, reason: 'origin_not_configured' };
    }
    const activeTiers = (area.radiusTiers || [])
      .filter((t) => t.active !== false && Number(t.maxKm) > 0)
      .sort((a, b) => Number(a.maxKm) - Number(b.maxKm));
    if (activeTiers.length === 0) {
      return { deliverable: true, fee: safeFallback };
    }
    const lat = Number(addrFields?.lat);
    const lng = Number(addrFields?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return {
        deliverable: !area.blockOutsideArea,
        fee: safeFallback,
        reason: 'address_coords_missing',
      };
    }
    const factor =
      typeof area.distanceFactor === 'number' && area.distanceFactor >= 1 ? area.distanceFactor : 1.25;
    const distanceKm = Math.round(calculateHaversineKmServer(area.originLat, area.originLng, lat, lng) * factor * 100) / 100;
    const matched = activeTiers.find((t) => distanceKm <= Number(t.maxKm));
    if (matched) {
      return { deliverable: true, fee: roundMoney(matched.fee), distanceKm };
    }
    return {
      deliverable: !area.blockOutsideArea,
      fee: roundMoney(activeTiers[activeTiers.length - 1].fee),
      distanceKm,
      reason: 'outside_radius',
    };
  }
  // mode === 'neighborhood'
  const activeRules = (area.neighborhoods || []).filter(
    (n) => n.active !== false && normalizeAreaTextServer(n.name).length > 0
  );
  if (activeRules.length === 0) {
    return { deliverable: true, fee: safeFallback };
  }
  const targetNb = normalizeAreaTextServer(addrFields?.neighborhood);
  const targetCity = normalizeAreaTextServer(addrFields?.city);
  if (!targetNb) {
    return { deliverable: !area.blockOutsideArea, fee: safeFallback, reason: 'neighborhood_not_served' };
  }
  const matchedRule = activeRules.find((rule) => {
    const rName = normalizeAreaTextServer(rule.name);
    const rCity = normalizeAreaTextServer(rule.city);
    const nameMatch = rName === targetNb || targetNb.includes(rName) || rName.includes(targetNb);
    if (!nameMatch) return false;
    if (rCity && targetCity) return rCity === targetCity;
    return true;
  });
  if (matchedRule) {
    return { deliverable: true, fee: roundMoney(matchedRule.fee) };
  }
  return { deliverable: !area.blockOutsideArea, fee: safeFallback, reason: 'neighborhood_not_served' };
}

function sanitizeComplementGroup(id, raw) {
  if (!raw || typeof raw !== 'object' || raw.active === false) return null;

  const options = Array.isArray(raw.options)
    ? raw.options
        .filter(
          (opt) =>
            opt &&
            typeof opt === 'object' &&
            opt.active !== false &&
            String(opt.id || '').trim() !== '' &&
            String(opt.name || '').trim() !== ''
        )
        .map((opt) => {
          const item = {
            id: String(opt.id).trim(),
            name: String(opt.name).trim(),
            price: Math.max(0, roundMoney(Number(opt.price || 0))),
            active: true,
          };
          if (opt.description != null && String(opt.description).trim() !== '') {
            item.description = String(opt.description).trim();
          }
          if (opt.imageUrl != null && String(opt.imageUrl).trim() !== '') {
            item.imageUrl = String(opt.imageUrl).trim();
          }
          return item;
        })
    : [];

  if (options.length === 0) return null;

  const required = raw.required === true;
  const allowMultiple = raw.allowMultiple === true;
  let minSelections;
  let maxSelections;
  let allowRepeat;

  if (!allowMultiple) {
    maxSelections = 1;
    allowRepeat = false;
    minSelections = required ? 1 : 0;
  } else {
    maxSelections = Math.max(1, Math.floor(Number(raw.maxSelections) || 1));
    const rawMin = Math.floor(Number(raw.minSelections) || 0);
    const clampedMin = Math.min(rawMin, maxSelections);
    minSelections = required ? Math.max(1, clampedMin) : Math.max(0, clampedMin);
    allowRepeat = raw.allowRepeat === true;
  }

  const pricingMode = raw.pricingMode === 'same_price' ? 'same_price' : 'per_option';
  const uniformPrice = Math.max(0, roundMoney(Number(raw.uniformPrice || 0)));
  const productIds = Array.isArray(raw.productIds)
    ? raw.productIds.map((pid) => String(pid || '').trim()).filter(Boolean)
    : [];
  const sortOrder = Number.isFinite(Number(raw.sortOrder)) ? Number(raw.sortOrder) : 0;

  return {
    id: String(id),
    name: String(raw.name || '').trim(),
    active: true,
    pricingMode,
    uniformPrice,
    required,
    allowMultiple,
    minSelections,
    maxSelections,
    allowRepeat,
    options,
    productIds,
    sortOrder,
  };
}

async function loadActiveComplementGroups(enterpriseId) {
  const snap = await db().collection(`enterprises/${enterpriseId}/complementGroups`).get();
  return snap.docs
    .map((d) => sanitizeComplementGroup(d.id, d.data() || {}))
    .filter(Boolean)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

function normalizeStoreSlug(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function partsInZone(now, timeZone) {
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
  }).format(now);
  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const day = dayMap[weekday] ?? now.getUTCDay();
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = timeParts.find((p) => p.type === 'hour')?.value || '00';
  const minute = timeParts.find((p) => p.type === 'minute')?.value || '00';
  return { day, hhmm: `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}` };
}

function isWithinOpeningHours(hours, now, timeZone = 'America/Sao_Paulo') {
  const list = Array.isArray(hours) ? hours : [];
  const { day, hhmm } = partsInZone(now, timeZone);
  const entry = list.find((h) => Number(h.day) === day);
  if (!entry || entry.closed) return false;
  return hhmm >= String(entry.open || '') && hhmm <= String(entry.close || '');
}

function resolveOnlineStoreOpen(input) {
  if (!input.hasEntitlement) return { isOpen: false, closedReason: 'plan' };
  if (!input.enabled) return { isOpen: false, closedReason: 'disabled' };
  return { isOpen: true };
}

function sanitizeUtm(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cleanField = (val, lower = true) => {
    if (val == null) return undefined;
    const str = String(val)
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, 120);
    if (!str) return undefined;
    return lower ? str.toLowerCase() : str;
  };
  const out = {};
  const source = cleanField(raw.source);
  const medium = cleanField(raw.medium);
  const campaign = cleanField(raw.campaign);
  const content = cleanField(raw.content);
  const term = cleanField(raw.term);
  const referrer = cleanField(raw.referrer, false);
  if (source) out.source = source;
  if (medium) out.medium = medium;
  if (campaign) out.campaign = campaign;
  if (content) out.content = content;
  if (term) out.term = term;
  if (referrer) out.referrer = referrer;
  return Object.keys(out).length > 0 ? out : null;
}

function buildOnlineOrderTotals(items, deliveryFee) {
  const subtotal = roundMoney(
    items.reduce((sum, item) => sum + Number(item.qty || 0) * Number(item.unitPrice || 0), 0)
  );
  return { subtotal, total: roundMoney(subtotal + Number(deliveryFee || 0)) };
}

function planHasOnlineOrders(plan) {
  if (!plan) return false;
  const entitlements = Array.isArray(plan.entitlements) ? plan.entitlements : [];
  if (entitlements.includes('online_orders')) return true;
  const code = String(plan.code || '');
  return code === 'pro' || code === 'ultra';
}

async function getOpenCashSession(enterpriseId) {
  const snap = await db().collection(`enterprises/${enterpriseId}/cashSessions`).get();
  const open = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((s) => s.status === 'open')
    .sort((a, b) => String(b.openedAt || '').localeCompare(String(a.openedAt || '')));
  return open[0] || null;
}

async function loadPlanForEnterprise(enterprise) {
  const sub = enterprise.subscription || {};
  if (sub.planId) {
    const snap = await db().doc(`plans/${sub.planId}`).get();
    if (snap.exists) return { id: snap.id, ...snap.data() };
  }
  const code = sub.planCode || 'free';
  const q = await db().collection('plans').where('code', '==', code).limit(1).get();
  if (!q.empty) return { id: q.docs[0].id, ...q.docs[0].data() };
  return { code, entitlements: [] };
}

async function loadStoreContextBySlug(slug) {
  const normalized = normalizeStoreSlug(slug);
  if (!normalized) {
    throw new HttpsError('invalid-argument', 'slug is required');
  }
  const indexSnap = await db().doc(`publicStoreIndex/${normalized}`).get();
  if (!indexSnap.exists) {
    throw new HttpsError('not-found', 'Store not found');
  }
  const enterpriseId = String(indexSnap.data().enterpriseId || '');
  if (!enterpriseId) {
    throw new HttpsError('not-found', 'Store not found');
  }
  const entSnap = await db().doc(`enterprises/${enterpriseId}`).get();
  if (!entSnap.exists) {
    throw new HttpsError('not-found', 'Store not found');
  }
  const enterprise = { id: entSnap.id, ...entSnap.data() };
  const onlineStore = enterprise.onlineStore || {};
  const plan = await loadPlanForEnterprise(enterprise);
  const openCash = await getOpenCashSession(enterpriseId);
  const openState = resolveOnlineStoreOpen({
    hasEntitlement: planHasOnlineOrders(plan),
    enabled: onlineStore.enabled === true,
    hours: onlineStore.openingHours || [],
    now: new Date(),
    hasOpenCash: Boolean(openCash),
    timeZone: 'America/Sao_Paulo',
  });
  return {
    slug: normalized,
    enterpriseId,
    enterprise,
    onlineStore,
    plan,
    openCash,
    ...openState,
  };
}

function assertTenantPosAccess(request, enterpriseId) {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required');
  }
  if (request.auth.token.platformAdmin === true) return;
  if (request.auth.token.enterpriseId !== enterpriseId) {
    throw new HttpsError('permission-denied', 'Wrong enterprise');
  }
  const role = request.auth.token.role;
  if (role === 'admin' || role === 'gestor' || role === 'operador') return;
  throw new HttpsError('permission-denied', 'Insufficient role');
}

function assertTenantAdminOrGestor(request, enterpriseId) {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required');
  }
  if (request.auth.token.platformAdmin === true) return;
  const ok =
    request.auth.token.enterpriseId === enterpriseId &&
    (request.auth.token.role === 'admin' || request.auth.token.role === 'gestor');
  if (!ok) {
    throw new HttpsError('permission-denied', 'admin or gestor required');
  }
}

function generateOrderCode() {
  const d = new Date();
  const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `OL-${ymd}-${suffix}`;
}

function generateSaleCode() {
  const d = new Date();
  const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `VD-${ymd}-${suffix}`;
}

async function pickFifoBatch(enterpriseId, productId, neededQty) {
  const snap = await db()
    .collection(`enterprises/${enterpriseId}/batches`)
    .where('productId', '==', productId)
    .get();
  const rows = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((b) => b.active !== false && Number(b.remainingQty || 0) > 0)
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const batch = rows[0];
  if (!batch) return null;
  if (Number(batch.remainingQty) < neededQty) return batch;
  return batch;
}

function isCategoryAvailableNow(cat, now, timeZone = 'America/Sao_Paulo') {
  if (!cat) return true;
  if (
    cat.deliveryStatus === 'inactive' ||
    cat.deliveryStatus === 'out_of_stock' ||
    cat.active === false
  ) {
    return false;
  }
  if (cat.restrictHours === true) {
    const { day, hhmm } = partsInZone(now, timeZone);
    const days = Array.isArray(cat.availableDays) ? cat.availableDays.map(Number) : [];
    if (!days.includes(day)) return false;
    const from = String(cat.availableFrom || '').trim();
    const to = String(cat.availableTo || '').trim();
    if (from && to) {
      if (from <= to) {
        if (hhmm < from || hhmm > to) return false;
      } else if (hhmm < from && hhmm > to) {
        return false;
      }
    }
  }
  return true;
}

async function loadStorefrontForSlugInternal(slug) {
  const ctx = await loadStoreContextBySlug(slug);
  const [productsSnap, complementGroups, categoriesSnap] = await Promise.all([
    db().collection(`enterprises/${ctx.enterpriseId}/products`).get(),
    loadActiveComplementGroups(ctx.enterpriseId),
    db().collection(`enterprises/${ctx.enterpriseId}/productCategories`).get(),
  ]);
  const categoryByName = new Map();
  const sortedCategories = categoriesSnap.docs
    .map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        ...data,
        name: String(data.name || '').trim(),
        sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
      };
    })
    .filter((c) => Boolean(c.name))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'pt-BR'));

  sortedCategories.forEach((cat) => {
    const key = cat.name.toLowerCase();
    if (key) categoryByName.set(key, cat);
  });

  const categoryOrder = sortedCategories
    .filter(
      (c) =>
        c.deliveryStatus !== 'inactive' &&
        c.deliveryStatus !== 'out_of_stock' &&
        c.active !== false
    )
    .map((c) => c.name);
  const now = new Date();
  const products = productsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((p) => {
      if (
        p.active === false ||
        p.showOnline !== true ||
        !(p.type === 'finished' || p.type !== 'raw' || Number(p.salePrice || 0) > 0)
      ) {
        return false;
      }
      const catKey = String(p.category || '').trim().toLowerCase();
      if (catKey && categoryByName.has(catKey)) {
        return isCategoryAvailableNow(categoryByName.get(catKey), now, 'America/Sao_Paulo');
      }
      return true;
    })
    .map((p) => {
      const { basePrice, effectivePrice } = computeEffectiveProductPrice(p);
      return {
        id: p.id,
        name: String(p.name || ''),
        category: p.category != null ? String(p.category) : undefined,
        description: p.description != null ? String(p.description) : undefined,
        salePrice: effectivePrice,
        originalPrice: basePrice,
        promoActive: p.promoActive === true,
        discountType: p.discountType === 'fixed' ? 'fixed' : p.discountType === 'percent' ? 'percent' : undefined,
        discountValue: typeof p.discountValue === 'number' ? Number(p.discountValue) : undefined,
        servingTemperature:
          p.servingTemperature === 'cold' || p.servingTemperature === 'hot'
            ? p.servingTemperature
            : undefined,
        isCombo: p.isCombo === true,
        comboItems: Array.isArray(p.comboItems) ? p.comboItems : undefined,
        servesCount: typeof p.servesCount === 'number' ? Number(p.servesCount) : undefined,
        featured: p.featured === true,
        imageUrl: p.imageUrl != null ? String(p.imageUrl) : undefined,
      };
    });

  const store = ctx.onlineStore || {};
  const storefront = {
    storeName: String(ctx.enterprise.tradeName || ctx.enterprise.name || ''),
    description: store.description != null ? String(store.description) : undefined,
    logoUrl: store.logoUrl != null ? String(store.logoUrl) : (ctx.enterprise.logoUrl || undefined),
    bannerUrl: store.bannerUrl != null ? String(store.bannerUrl) : undefined,
    bannerFit: store.bannerFit === 'contain' ? 'contain' : 'cover',
    bannerDesktopHeight:
      store.bannerDesktopHeight === 'compact' || store.bannerDesktopHeight === 'fullscreen'
        ? store.bannerDesktopHeight
        : 'medium',
    bannerPositionX:
      typeof store.bannerPositionX === 'number' ? Number(store.bannerPositionX) : 50,
    bannerPositionY:
      typeof store.bannerPositionY === 'number' ? Number(store.bannerPositionY) : 50,
    logoFit: store.logoFit === 'contain' ? 'contain' : 'cover',
    minOrderAmount: Number(store.minOrderAmount || 0),
    isOpen: ctx.isOpen,
    closedReason: ctx.closedReason,
    openingHours: Array.isArray(store.openingHours) ? store.openingHours : [],
    estimatedMinutes: Number(store.estimatedMinutes || 40),
    deliveryFee: Number(store.defaultDeliveryFee ?? ctx.enterprise.defaultDeliveryFee ?? 0),
    deliveryArea: sanitizeDeliveryArea(store.deliveryArea),
    loyalty: sanitizeLoyaltyConfig(store.loyalty),
    acceptDelivery: store.acceptDelivery !== false,
    acceptPickup: store.acceptPickup !== false,
    acceptTableOrders: store.acceptTableOrders !== false,
    paymentMethodsOnDelivery: Array.isArray(store.paymentMethodsOnDelivery)
      ? store.paymentMethodsOnDelivery
      : ['cash', 'pix', 'debit_card', 'credit_card'],
    acceptOnlinePix: store.acceptOnlinePix !== false && Boolean(store.pixKey || store.acceptOnlinePix),
    pixKey: store.pixKey != null ? String(store.pixKey) : undefined,
    pixMerchantName:
      store.pixMerchantName != null
        ? String(store.pixMerchantName)
        : String(ctx.enterprise.tradeName || ctx.enterprise.name || ''),
    pixMerchantCity:
      store.pixMerchantCity != null
        ? String(store.pixMerchantCity)
        : String(ctx.enterprise.city || 'BRASIL'),
    whatsapp: store.whatsapp != null ? String(store.whatsapp) : undefined,
    instagramUrl: store.instagramUrl != null ? String(store.instagramUrl) : undefined,
    googleReviewUrl: store.googleReviewUrl != null ? String(store.googleReviewUrl) : undefined,
    address: {
      street: String(ctx.enterprise.address || ''),
      number: String(ctx.enterprise.addressNumber || ctx.enterprise.number || ''),
      complement: String(ctx.enterprise.complement || ''),
      neighborhood: String(ctx.enterprise.neighborhood || ''),
      city: String(ctx.enterprise.city || ''),
      state: String(ctx.enterprise.state || ''),
      zipCode: String(ctx.enterprise.zipCode || ''),
    },
    products,
    categoryOrder,
    complementGroups,
  };
  return { enterpriseId: ctx.enterpriseId, slug: ctx.slug, onlineStore: store, storefront };
}

exports.normalizeStoreSlug = normalizeStoreSlug;
exports.resolveDeliveryQuoteServer = resolveDeliveryQuoteServer;
exports.loadStorefrontForSlugInternal = loadStorefrontForSlugInternal;
exports.sanitizeLoyaltyConfig = sanitizeLoyaltyConfig;
exports.setWalletPassSyncHook = setWalletPassSyncHook;
exports.processLoyaltyOnOrderAccept = processLoyaltyOnOrderAccept;
exports.processLoyaltyOnOrderReject = processLoyaltyOnOrderReject;
exports.resolveOnlineOrderLoyaltyRedemption = resolveOnlineOrderLoyaltyRedemption;

exports.getPublicStorefront = onCall(async (request) => {
  const slug = normalizeStoreSlug(request.data?.slug);
  return (await loadStorefrontForSlugInternal(slug)).storefront;
});

const LOW_CPU_CALLABLE_OPTS = { maxInstances: 2, memory: '256MiB', concurrency: 1 };

function draftRefOf(rawDraftId) {
  const draftId = String(rawDraftId || '').trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(draftId) ? db().doc(`onlineOrderDrafts/${draftId}`) : null;
}

/** Retorna se o rascunho pertence à loja; lança se ele já virou (ou está virando) pedido. */
function assertDraftNotConfirmed(draftSnap, enterpriseId) {
  const draft = draftSnap.exists ? draftSnap.data() || {} : null;
  if (!draft || draft.enterpriseId !== enterpriseId) return false;
  if (draft.status === 'confirmed' || draft.status === 'confirming') {
    throw new HttpsError('already-exists', 'draft_already_confirmed');
  }
  return true;
}

// `options` só é preenchido por código do servidor (ex.: MCP). `data` vem do cliente:
// `data.orderSource` é ignorado de propósito para a origem não ser forjada.
async function placeOnlineOrderInternal(data, options = {}) {
  const slug = normalizeStoreSlug(data?.slug);
  const ctx = await loadStoreContextBySlug(slug);
  if (!ctx.isOpen) {
    throw new HttpsError('failed-precondition', ctx.closedReason || 'store_closed');
  }

  const draftRef = draftRefOf(data?.draftId);
  if (draftRef) assertDraftNotConfirmed(await draftRef.get(), ctx.enterpriseId);

  const rawDeliveryType = data?.deliveryType;
  const deliveryType =
    rawDeliveryType === 'delivery'
      ? 'delivery'
      : rawDeliveryType === 'table'
        ? 'table'
        : 'pickup';
  const paymentMethod = String(data?.paymentMethod || 'cash');
  if (!['cash', 'pix', 'debit_card', 'credit_card'].includes(paymentMethod)) {
    throw new HttpsError('invalid-argument', 'Invalid paymentMethod');
  }
  const paymentChannel =
    deliveryType !== 'table' && (data?.paymentChannel === 'online' || paymentMethod === 'pix')
      ? 'online'
      : 'on_delivery';
  const paymentStatus =
    paymentChannel === 'online' ? 'awaiting_confirmation' : 'pay_on_delivery';

  const customerName = String(data?.customerName || '').trim();
  const customerPhone = String(data?.customerPhone || '').trim();
  if (!customerName || (deliveryType !== 'table' && !customerPhone)) {
    throw new HttpsError('invalid-argument', 'customerName and customerPhone required');
  }
  if (deliveryType === 'table' && !isCompleteTablePhone(customerPhone)) {
    throw new HttpsError('invalid-argument', 'Informe um telefone válido com DDD');
  }

  const rawItems = Array.isArray(data?.items) ? data.items : [];
  if (rawItems.length === 0) {
    throw new HttpsError('invalid-argument', 'items required');
  }

  const rawScheduledFor = String(data?.scheduledFor || '').trim();
  let scheduledForIso = null;
  if (rawScheduledFor) {
    const parsedScheduledMs = Date.parse(rawScheduledFor);
    if (Number.isNaN(parsedScheduledMs) || parsedScheduledMs < Date.now() - 5 * 60 * 1000) {
      throw new HttpsError(
        'invalid-argument',
        'Horário de agendamento inválido ou no passado.'
      );
    }
    scheduledForIso = new Date(parsedScheduledMs).toISOString();
  }

  const store = ctx.onlineStore || {};
  if (deliveryType === 'delivery' && store.acceptDelivery === false) {
    throw new HttpsError('failed-precondition', 'delivery_disabled');
  }
  if (deliveryType === 'pickup' && store.acceptPickup === false) {
    throw new HttpsError('failed-precondition', 'pickup_disabled');
  }
  if (deliveryType === 'table' && store.acceptTableOrders === false) {
    throw new HttpsError('failed-precondition', 'table_orders_disabled');
  }

  const rawAddrFieldsForQuote =
    data?.customerAddressFields && typeof data.customerAddressFields === 'object'
      ? data.customerAddressFields
      : null;

  if (deliveryType === 'delivery') {
    const reqStreet = String(rawAddrFieldsForQuote?.street || '').trim();
    const reqNumber = String(rawAddrFieldsForQuote?.number || '').trim();
    const reqNeighborhood = String(rawAddrFieldsForQuote?.neighborhood || '').trim();
    const reqCity = String(rawAddrFieldsForQuote?.city || '').trim();
    if (!reqStreet || !reqNumber || !reqNeighborhood || !reqCity) {
      throw new HttpsError(
        'invalid-argument',
        'Informe rua, número, bairro e cidade completos para entrega.'
      );
    }
  }

  const baseDeliveryFee = Number(store.defaultDeliveryFee ?? ctx.enterprise.defaultDeliveryFee ?? 0);
  const deliveryQuote =
    deliveryType === 'delivery'
      ? resolveDeliveryQuoteServer(store.deliveryArea, baseDeliveryFee, rawAddrFieldsForQuote)
      : { deliverable: true, fee: 0, distanceKm: undefined };

  if (deliveryType === 'delivery' && !deliveryQuote.deliverable) {
    throw new HttpsError('failed-precondition', 'out_of_delivery_area');
  }

  const deliveryFee = deliveryType === 'delivery' ? Number(deliveryQuote.fee || 0) : 0;

  const activeComplementGroups = await loadActiveComplementGroups(ctx.enterpriseId);

  const validatedItems = [];
  for (const line of rawItems) {
    const productId = String(line.productId || '');
    const qty = Number(line.qty || 0);
    if (!productId || !(qty > 0)) {
      throw new HttpsError('invalid-argument', 'Invalid item');
    }
    const prodSnap = await db().doc(`enterprises/${ctx.enterpriseId}/products/${productId}`).get();
    if (!prodSnap.exists) {
      throw new HttpsError('failed-precondition', 'product_missing');
    }
    const product = prodSnap.data() || {};
    if (
      product.active === false ||
      product.showOnline !== true ||
      !(Number(product.salePrice || 0) > 0)
    ) {
      throw new HttpsError('failed-precondition', 'product_unavailable');
    }
    const { effectivePrice: resolvedBasePrice } = computeEffectiveProductPrice(product);

    const linkedGroups = activeComplementGroups.filter(
      (g) => Array.isArray(g.productIds) && g.productIds.includes(productId) && g.options.length > 0
    );
    const rawComplements = Array.isArray(line.complements) ? line.complements : [];
    const requestedByGroup = new Map();
    for (const c of rawComplements) {
      if (!c || typeof c !== 'object') continue;
      const gId = String(c.groupId || '').trim();
      const oId = String(c.optionId || '').trim();
      const cQty = Math.floor(Number(c.qty || 0));
      if (!gId || !oId || cQty <= 0) continue;
      if (!requestedByGroup.has(gId)) requestedByGroup.set(gId, new Map());
      const optMap = requestedByGroup.get(gId);
      optMap.set(oId, (optMap.get(oId) || 0) + cQty);
    }

    const selectedComplements = [];
    for (const group of linkedGroups) {
      const requestedOpts = requestedByGroup.get(group.id) || new Map();
      const effectiveMin = group.required
        ? Math.max(1, group.minSelections)
        : Math.max(0, group.minSelections);
      const effectiveMax = group.allowMultiple ? Math.max(1, group.maxSelections) : 1;

      let totalSelected = 0;
      for (const option of group.options) {
        const optQty = requestedOpts.get(option.id) || 0;
        if (optQty <= 0) continue;
        if (!group.allowRepeat && optQty > 1) {
          throw new HttpsError(
            'invalid-argument',
            `Não é permitido repetir opções no complemento "${group.name}".`
          );
        }
        totalSelected += optQty;
        const optionUnitPrice =
          group.pricingMode === 'same_price'
            ? Math.max(0, roundMoney(Number(group.uniformPrice || 0)))
            : Math.max(0, roundMoney(Number(option.price || 0)));
        selectedComplements.push({
          groupId: group.id,
          groupName: group.name,
          optionId: option.id,
          optionName: option.name,
          qty: optQty,
          unitPrice: optionUnitPrice,
        });
      }

      if (totalSelected < effectiveMin) {
        throw new HttpsError(
          'invalid-argument',
          `Selecione pelo menos ${effectiveMin} opção(ões) em "${group.name}".`
        );
      }
      if (totalSelected > effectiveMax) {
        throw new HttpsError(
          'invalid-argument',
          `Selecione no máximo ${effectiveMax} opção(ões) em "${group.name}".`
        );
      }
    }

    const baseUnitPrice = resolvedBasePrice;
    const complementsTotal = roundMoney(
      selectedComplements.reduce((sum, c) => sum + c.unitPrice * c.qty, 0)
    );
    const unitPrice = roundMoney(baseUnitPrice + complementsTotal);

    const clientPrice = Number(line.unitPrice);
    if (Number.isFinite(clientPrice) && Math.abs(clientPrice - unitPrice) > 0.009) {
      throw new HttpsError('failed-precondition', 'price_changed');
    }
    const itemObj = {
      productId,
      productName: String(product.name || ''),
      productSku: String(product.sku || ''),
      unit: String(product.unit || 'un'),
      qty,
      baseUnitPrice,
      unitPrice,
      lineTotal: roundMoney(unitPrice * qty),
    };
    if (selectedComplements.length > 0) {
      itemObj.complements = selectedComplements;
    }
    if (line.notes != null && String(line.notes).trim() !== '') {
      itemObj.notes = String(line.notes).trim();
    }
    validatedItems.push(itemObj);
  }

  const { subtotal, total: baseTotal } = buildOnlineOrderTotals(validatedItems, deliveryFee);
  const code = generateOrderCode();
  const timestamp = nowIso();
  const ordersCollection = db().collection(`enterprises/${ctx.enterpriseId}/onlineOrders`);
  const ref = options.orderId ? ordersCollection.doc(options.orderId) : ordersCollection.doc();

  const rawAddrFields = data?.customerAddressFields;
  const parsedLat = Number(rawAddrFields?.lat);
  const parsedLng = Number(rawAddrFields?.lng);
  const customerAddressFields =
    rawAddrFields && typeof rawAddrFields === 'object'
      ? {
          cep: rawAddrFields.cep ? String(rawAddrFields.cep) : '',
          street: rawAddrFields.street ? String(rawAddrFields.street) : '',
          number: rawAddrFields.number ? String(rawAddrFields.number) : '',
          complement: rawAddrFields.complement ? String(rawAddrFields.complement) : '',
          neighborhood: rawAddrFields.neighborhood ? String(rawAddrFields.neighborhood) : '',
          city: rawAddrFields.city ? String(rawAddrFields.city) : '',
          state: rawAddrFields.state ? String(rawAddrFields.state) : '',
          ...(Number.isFinite(parsedLat) && Number.isFinite(parsedLng)
            ? { lat: parsedLat, lng: parsedLng }
            : {}),
        }
      : null;

  let tableContext = null;
  if (deliveryType === 'table') {
    const rawTableCode = normalizeStoreSlug(data?.tableCode || '');
    const tablesSnap = await db()
      .collection(`enterprises/${ctx.enterpriseId}/tables`)
      .where('active', '==', true)
      .get();
    const matchedTableDoc = tablesSnap.docs.find((d) => {
      const td = d.data() || {};
      return (
        normalizeStoreSlug(td.qrCodeSlug || '') === rawTableCode ||
        normalizeStoreSlug(`mesa-${td.number || ''}`) === rawTableCode ||
        normalizeStoreSlug(td.number || '') === rawTableCode
      );
    });
    if (matchedTableDoc) {
      tableContext = { id: matchedTableDoc.id, ...(matchedTableDoc.data() || {}) };
      if (tableContext.acceptingOrders === false) {
        throw new HttpsError('failed-precondition', 'table_disabled');
      }
    }
  }

  // Resolve loyalty reward redemption AFTER all validations (including table_disabled)
  const loyaltyRedemption = await resolveOnlineOrderLoyaltyRedemption({
    firestore: db(),
    enterpriseId: ctx.enterpriseId,
    enterprise: ctx.enterprise,
    orderId: ref.id,
    customerPhone,
    subtotal,
    redeemRequested: data?.redeemLoyaltyReward === true,
    auth: options.auth || null,
    verifiedCustomerPhoneDigits: options.verifiedCustomerPhoneDigits || '',
  });
  const loyaltyDiscount = loyaltyRedemption.redeemed ? loyaltyRedemption.loyaltyDiscount : 0;
  const total = roundMoney(Math.max(0, baseTotal - loyaltyDiscount));

  let tableSessionId = null;
  let linkedCustomerName = customerName;
  let linkedCustomerPhone = customerPhone;
  let claimToken;
  let docData;

  try {
    if (tableContext) {
      const persistedPhone = normalizeNationalPhone(customerPhone);
      linkedCustomerPhone = persistedPhone;
      const openSessionsSnap = await db()
        .collection(`enterprises/${ctx.enterpriseId}/tableSessions`)
        .where('tableId', '==', tableContext.id)
        .get();

      const openSessions = openSessionsSnap.docs
        .map((d) => ({ id: d.id, ref: d.ref, ...(d.data() || {}) }))
        .filter((s) => s.status === 'open');

      const matchedSession = matchTableSessionForQrOrder(openSessions, persistedPhone);

      if (matchedSession) {
        tableSessionId = matchedSession.id;
        linkedCustomerName = String(matchedSession.customerName || customerName);
        linkedCustomerPhone = normalizeNationalPhone(matchedSession.customerPhone || persistedPhone);
        const nextSub = roundMoney(Number(matchedSession.subtotal || 0) + subtotal);
        await matchedSession.ref.update({
          orderIds: [...(Array.isArray(matchedSession.orderIds) ? matchedSession.orderIds : []), ref.id],
          subtotal: nextSub,
          total: nextSub,
          remainingSubtotal: roundMoney(
            (typeof matchedSession.remainingSubtotal === 'number'
              ? matchedSession.remainingSubtotal
              : Number(matchedSession.subtotal || 0)) + subtotal
          ),
          customerName: linkedCustomerName,
          customerPhone: linkedCustomerPhone,
          updatedAt: timestamp,
        });
      } else {
        const newSessRef = db().collection(`enterprises/${ctx.enterpriseId}/tableSessions`).doc();
        tableSessionId = newSessRef.id;
        await newSessRef.set({
          tableId: tableContext.id,
          tableNumber: String(tableContext.number || ''),
          status: 'open',
          openedByType: 'customer',
          claimedBy: 'customer',
          customerName: linkedCustomerName,
          customerPhone: linkedCustomerPhone,
          orderIds: [ref.id],
          subtotal,
          total,
          amountPaid: 0,
          remainingSubtotal: subtotal,
          openedAt: timestamp,
          updatedAt: timestamp,
        });
      }

      await db().doc(`enterprises/${ctx.enterpriseId}/tables/${tableContext.id}`).update({
        status: 'occupied',
        activeSessionId: tableContext.activeSessionId || tableSessionId,
        customerName: tableContext.customerName || linkedCustomerName,
        customerPhone: tableContext.customerPhone || linkedCustomerPhone,
        updatedAt: timestamp,
      });
    }

    const isTableQrOrder = deliveryType === 'table';
    const baseOrderSource = options.orderSource === 'mcp_agent' ? 'mcp_agent' : 'online_catalog';
    const utm = sanitizeUtm(data?.utm);
    docData = {
      code,
      status: isTableQrOrder ? 'accepted' : 'pending',
      fulfillmentStatus: isTableQrOrder ? 'preparing' : 'pending',
      customerName: tableContext
        ? `Mesa ${tableContext.number} · ${linkedCustomerName}`
        : customerName,
      customerPhone: linkedCustomerPhone,
      customerPhoneDigits:
        normalizeBrPhoneDigits(linkedCustomerPhone) || String(linkedCustomerPhone).replace(/\D/g, ''),
      customerAddress:
        data?.customerAddress != null ? String(data.customerAddress) : null,
      customerAddressFields,
      deliveryType,
      deliveryFee,
      paymentMethod,
      paymentChannel,
      paymentStatus,
      orderSource: isTableQrOrder ? 'table_qr' : baseOrderSource,
      requestedByType: 'customer',
      tableId: tableContext ? tableContext.id : null,
      tableNumber: tableContext ? String(tableContext.number || '') : null,
      tableSessionId,
      items: validatedItems,
      subtotal,
      ...(loyaltyRedemption.redeemed
        ? {
            loyaltyDiscount,
            loyaltyRewardRedeemed: true,
            loyaltyRewardLabel: loyaltyRedemption.loyaltyRewardLabel,
          }
        : {}),
      total,
      notes: data?.notes != null ? String(data.notes) : null,
      ...(utm ? { utm } : {}),
      ...(scheduledForIso ? { scheduledFor: scheduledForIso } : {}),
      ...(isTableQrOrder ? { acceptedAt: timestamp, preparingAt: timestamp } : {}),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    Object.keys(docData).forEach((k) => {
      if (docData[k] === null || docData[k] === undefined) delete docData[k];
    });

    if (options.orderId) {
      // Id reservado: `create` falha se o pedido já existir, impedindo duplicidade em retentativas.
      await ref.create(docData);
    } else if (draftRef) {
      // Reconfere o rascunho na mesma transação do pedido: o chat pode tê-lo confirmado nesse meio-tempo.
      await db().runTransaction(async (tx) => {
        const draftSnap = await tx.get(draftRef);
        const ownsDraft = assertDraftNotConfirmed(draftSnap, ctx.enterpriseId);
        tx.set(ref, docData);
        if (ownsDraft) {
          const draftData = draftSnap.data() || {};
          const draftUpdate = {
            status: 'confirmed',
            confirmedOrderId: ref.id,
            confirmedOrderCode: code,
            updatedAt: timestamp,
          };
          if (!draftData.sessionPhoneDigits) {
            const rawDigits = String(docData.customerPhoneDigits || linkedCustomerPhone || '').replace(
              /\D/g,
              ''
            );
            const normalizedPhone =
              rawDigits.startsWith('55') && (rawDigits.length === 12 || rawDigits.length === 13)
                ? rawDigits.slice(2)
                : rawDigits;
            if (normalizedPhone) {
              draftUpdate.sessionPhoneDigits = normalizedPhone;
            }
          }
          tx.update(draftRef, draftUpdate);
        }
      });
    } else {
      await ref.set(docData);
    }
  } catch (writeErr) {
    if (loyaltyRedemption.redeemed) {
      await rollbackOnlineOrderLoyaltyRedemption({
        firestore: db(),
        enterpriseId: ctx.enterpriseId,
        phoneDigits: loyaltyRedemption.phoneDigits,
        orderId: ref.id,
        actorUid: options.auth?.uid || '',
      });
    }
    throw writeErr;
  }

  if (tableSessionId) {
    const sessRef = db().doc(`enterprises/${ctx.enterpriseId}/tableSessions/${tableSessionId}`);
    const sessSnap = await sessRef.get();
    const sessData = sessSnap.data() || {};
    if (!String(sessData.claimTokenHash || '').trim()) {
      claimToken = mintClaimToken();
      await sessRef.update({
        claimTokenHash: hashClaimToken(claimToken),
        claimedAt: timestamp,
        claimedBy: sessData.claimedBy || 'customer',
        updatedAt: timestamp,
      });
    }
  }

  if (loyaltyRedemption.redeemed && loyaltyRedemption.card) {
    await notifyWalletPassSync({
      firestore: db(),
      enterpriseId: ctx.enterpriseId,
      enterprise: ctx.enterprise,
      card: loyaltyRedemption.card,
      alertMessage: loyaltyRedemption.alertMessage,
    });
  }

  // Cliente do cardápio entra no cadastro assim que o pedido é feito.
  try {
    const customerResult = await findOrCreateCustomerFromOrder(db(), ctx.enterpriseId, docData);
    if (customerResult.customerId) {
      await ref.update({ customerId: customerResult.customerId, updatedAt: timestamp });
    }
  } catch (custErr) {
    console.warn('findOrCreateCustomerFromOrder skipped:', custErr?.message || custErr);
  }

  // Incremento não-bloqueante da telemetria diária da vitrine (ordersPlaced + products.*.orders)
  try {
    await recordOrderPlacedTelemetry(db(), ctx.enterpriseId, validatedItems);
  } catch (telemetryErr) {
    console.warn('recordOrderPlacedTelemetry skipped:', telemetryErr?.message || telemetryErr);
  }

  // Disparo automático não-bloqueante via WhatsApp (Plano Ultra ativo)
  const PUBLIC_APP_ORIGIN = 'https://app.ds3i.com.br';
  const storeName = String(ctx.enterprise.tradeName || ctx.enterprise.name || slug);
  const rawOrigin =
    typeof data?.origin === 'string' && /^https?:\/\//i.test(data.origin)
      ? data.origin.replace(/\/+$/, '')
      : '';
  const clientOrigin =
    rawOrigin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawOrigin)
      ? rawOrigin
      : PUBLIC_APP_ORIGIN;
  const trackLink = `${clientOrigin}/p/${slug}/order/${ref.id}`;
  const modeLabel = deliveryType === 'delivery' ? 'Entrega' : 'Retirada no balcão';
  const itemsText = formatOrderItemsText(validatedItems);

  await Promise.all([
    dispatchEnterpriseWhatsappEvent({
      enterpriseId: ctx.enterpriseId,
      enterprise: ctx.enterprise,
      event: 'orderReceived',
      recipientPhone: customerPhone,
      orderId: ref.id,
      vars: {
        cliente: customerName,
        codigo: code,
        loja: storeName,
        itens: itemsText,
        total: formatCurrencyBrl(total),
        modalidade: modeLabel,
        link: trackLink,
      },
    }),
    dispatchEnterpriseWhatsappEvent({
      enterpriseId: ctx.enterpriseId,
      enterprise: ctx.enterprise,
      event: 'storeOwnerNewOrder',
      recipientPhone:
        ctx.enterprise.whatsappIntegration?.ownerAlertPhone || ctx.onlineStore?.whatsapp || '',
      orderId: ref.id,
      vars: {
        cliente: customerName,
        telefone: customerPhone,
        codigo: code,
        loja: storeName,
        itens: itemsText,
        total: formatCurrencyBrl(total),
        modalidade: modeLabel,
        link: trackLink,
      },
    }),
  ]);

  return claimToken ? { orderId: ref.id, code, claimToken } : { orderId: ref.id, code };
}

exports.placeOnlineOrderInternal = placeOnlineOrderInternal;

exports.placeOnlineOrder = onCall(LOW_CPU_CALLABLE_OPTS, async (request) =>
  placeOnlineOrderInternal(request.data, { auth: request.auth })
);

exports.upsertOnlineStoreConfig = onCall(LOW_CPU_CALLABLE_OPTS, async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  if (!enterpriseId) throw new HttpsError('invalid-argument', 'enterpriseId required');
  assertTenantAdminOrGestor(request, enterpriseId);

  const onlineStore = request.data?.onlineStore || {};
  const slug = normalizeStoreSlug(onlineStore.slug);
  if (!slug) throw new HttpsError('invalid-argument', 'slug required');

  const indexRef = db().doc(`publicStoreIndex/${slug}`);
  const indexSnap = await indexRef.get();
  if (indexSnap.exists && String(indexSnap.data().enterpriseId) !== enterpriseId) {
    throw new HttpsError('already-exists', 'Slug already in use');
  }

  const entRef = db().doc(`enterprises/${enterpriseId}`);
  const entSnap = await entRef.get();
  if (!entSnap.exists) throw new HttpsError('not-found', 'Enterprise not found');
  const storedOnlineStore = entSnap.data()?.onlineStore || {};
  const prevSlug = normalizeStoreSlug(storedOnlineStore.slug || '');

  const payload = {
    enabled: onlineStore.enabled === true,
    slug,
    openingHours: Array.isArray(onlineStore.openingHours) ? onlineStore.openingHours : [],
    estimatedMinutes: Number(onlineStore.estimatedMinutes || 40),
    acceptDelivery: onlineStore.acceptDelivery !== false,
    acceptPickup: onlineStore.acceptPickup !== false,
    acceptTableOrders:
      onlineStore.acceptTableOrders !== undefined
        ? onlineStore.acceptTableOrders !== false
        : entSnap.data()?.onlineStore?.acceptTableOrders !== false,
    defaultDeliveryFee: Number(onlineStore.defaultDeliveryFee || 0),
    minOrderAmount: Number(onlineStore.minOrderAmount || 0),
    paymentMethodsOnDelivery: Array.isArray(onlineStore.paymentMethodsOnDelivery)
      ? onlineStore.paymentMethodsOnDelivery
      : ['cash', 'pix'],
    acceptOnlinePix: onlineStore.acceptOnlinePix !== false,
    pixKey: onlineStore.pixKey != null ? String(onlineStore.pixKey).trim() : null,
    pixMerchantName:
      onlineStore.pixMerchantName != null ? String(onlineStore.pixMerchantName).trim() : null,
    pixMerchantCity:
      onlineStore.pixMerchantCity != null ? String(onlineStore.pixMerchantCity).trim() : null,
    whatsapp: onlineStore.whatsapp != null ? String(onlineStore.whatsapp) : null,
    description: onlineStore.description != null ? String(onlineStore.description).trim() : null,
    instagramUrl: onlineStore.instagramUrl != null ? String(onlineStore.instagramUrl) : null,
    googleReviewUrl:
      onlineStore.googleReviewUrl != null ? String(onlineStore.googleReviewUrl) : null,
    logoUrl: onlineStore.logoUrl != null ? String(onlineStore.logoUrl) : null,
    bannerUrl: onlineStore.bannerUrl != null ? String(onlineStore.bannerUrl) : null,
    bannerFit: onlineStore.bannerFit === 'contain' ? 'contain' : 'cover',
    bannerDesktopHeight:
      onlineStore.bannerDesktopHeight === 'compact' ||
      onlineStore.bannerDesktopHeight === 'fullscreen'
        ? onlineStore.bannerDesktopHeight
        : 'medium',
    bannerPositionX:
      typeof onlineStore.bannerPositionX === 'number'
        ? Math.min(100, Math.max(0, Math.round(onlineStore.bannerPositionX)))
        : 50,
    bannerPositionY:
      typeof onlineStore.bannerPositionY === 'number'
        ? Math.min(100, Math.max(0, Math.round(onlineStore.bannerPositionY)))
        : 50,
    logoFit: onlineStore.logoFit === 'contain' ? 'contain' : 'cover',
    deliveryArea: sanitizeDeliveryArea(onlineStore.deliveryArea),
    loyalty: sanitizeLoyaltyConfig(onlineStore.loyalty),
    // Cliente que não envia as flags mantém o opt-out já salvo.
    ...sanitizeAiDiscoveryFlags({
      aiDiscoveryEnabled: onlineStore.aiDiscoveryEnabled ?? storedOnlineStore.aiDiscoveryEnabled,
      mcpOrderingEnabled: onlineStore.mcpOrderingEnabled ?? storedOnlineStore.mcpOrderingEnabled,
    }),
  };
  [
    'pixKey',
    'pixMerchantName',
    'pixMerchantCity',
    'whatsapp',
    'description',
    'instagramUrl',
    'googleReviewUrl',
    'logoUrl',
    'bannerUrl',
  ].forEach((k) => {
    if (payload[k] === null || payload[k] === undefined || payload[k] === '') {
      delete payload[k];
    }
  });

  const productsSnap = await db().collection(`enterprises/${enterpriseId}/products`).get();
  const products = productsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const indexDoc = buildPublicStoreIndexSummary({
    enterpriseId,
    slug,
    enterprise: entSnap.data(),
    onlineStore: payload,
    products,
    updatedAt: nowIso(),
  });

  const batch = db().batch();
  if (prevSlug && prevSlug !== slug) {
    batch.delete(db().doc(`publicStoreIndex/${prevSlug}`));
  }
  batch.set(indexRef, indexDoc, { merge: false });
  batch.set(
    entRef,
    { onlineStore: payload, updatedAt: nowIso() },
    { merge: true }
  );
  await batch.commit();
});

exports.acceptOnlineOrder = onCall(async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const orderId = String(request.data?.orderId || '').trim();
  if (!enterpriseId || !orderId) {
    throw new HttpsError('invalid-argument', 'enterpriseId and orderId required');
  }
  assertTenantPosAccess(request, enterpriseId);

  const orderRef = db().doc(`enterprises/${enterpriseId}/onlineOrders/${orderId}`);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists) throw new HttpsError('not-found', 'Order not found');
  const order = orderSnap.data() || {};
  if (order.status !== 'pending') {
    throw new HttpsError('failed-precondition', 'Order is not pending');
  }

  const openCash = await getOpenCashSession(enterpriseId);
  if (!openCash) {
    throw new HttpsError('failed-precondition', 'no_open_cash');
  }

  const timestamp = nowIso();
  let linkedCustomerId = order.customerId ? String(order.customerId) : '';
  try {
    const customerResult = await findOrCreateCustomerFromOrder(db(), enterpriseId, order);
    if (customerResult.customerId) linkedCustomerId = customerResult.customerId;
  } catch (custErr) {
    console.warn('findOrCreateCustomerFromOrder skipped:', custErr?.message || custErr);
  }
  const saleRef = db().collection(`enterprises/${enterpriseId}/sales`).doc();
  const saleCode = generateSaleCode();
  const items = Array.isArray(order.items) ? order.items : [];

  const batch = db().batch();
  const persistedItems = [];

  for (const item of items) {
    const qty = Number(item.qty || 0);
    const unitPrice = Number(item.unitPrice || 0);
    let unitCost = 0;
    let batchId;
    let lotCode;
    let remaining;

    const fifo = await pickFifoBatch(enterpriseId, item.productId, qty);
    if (fifo) {
      batchId = fifo.id;
      lotCode = fifo.lotCode != null ? String(fifo.lotCode) : undefined;
      unitCost = Number(fifo.unitCost ?? fifo.costPrice ?? 0);
      remaining = Math.max(0, Number(fifo.remainingQty || 0) - qty);
      batch.update(db().doc(`enterprises/${enterpriseId}/batches/${fifo.id}`), {
        remainingQty: remaining,
        updatedAt: timestamp,
      });
    } else {
      const prodSnap = await db()
        .doc(`enterprises/${enterpriseId}/products/${item.productId}`)
        .get();
      unitCost = Number(prodSnap.data()?.costPrice || 0);
    }

    const movRef = db().collection(`enterprises/${enterpriseId}/stockMovements`).doc();
    batch.set(movRef, {
      productId: item.productId,
      productName: item.productName,
      productSku: item.productSku,
      unit: item.unit,
      batchId: batchId || null,
      lotCode: lotCode || null,
      type: 'OUT',
      qty,
      unitCost,
      reason: `Online order ${order.code}`,
      refId: saleRef.id,
      createdBy: request.auth.uid,
      createdAt: timestamp,
    });

    persistedItems.push({
      productId: item.productId,
      productName: item.productName,
      productSku: item.productSku,
      unit: item.unit,
      qty,
      unitPrice,
      unitCost,
      lineTotal: Number(item.lineTotal || roundMoney(qty * unitPrice)),
      ...(batchId ? { batchId } : {}),
      ...(lotCode ? { lotCode } : {}),
    });
  }

  const totalCost = roundMoney(persistedItems.reduce((s, i) => s + i.unitCost * i.qty, 0));
  const total = Number(order.total || 0);

  batch.set(saleRef, {
    code: saleCode,
    ...(linkedCustomerId ? { customerId: linkedCustomerId } : {}),
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    customerAddress: order.customerAddress || null,
    sellerUid: request.auth.uid,
    sellerEmail: request.auth.token.email || null,
    items: persistedItems,
    subtotal: Number(order.subtotal || 0),
    discountAmount: 0,
    discountPercent: 0,
    total,
    totalCost,
    grossProfit: roundMoney(total - totalCost),
    payments: [{ method: order.paymentMethod || 'cash', amount: total }],
    paidAmount: total,
    changeAmount: 0,
    deliveryType: order.deliveryType || 'pickup',
    deliveryAddress: order.customerAddress || null,
    deliveryFee: Number(order.deliveryFee || 0),
    notes: order.notes || null,
    channel: 'online',
    orderSource: order.orderSource || 'online_catalog',
    onlineOrderId: orderId,
    ...(order.utm ? { utm: order.utm } : {}),
    ...(order.couponCode ? { couponCode: order.couponCode } : {}),
    ...(Number(order.couponDiscount || 0) > 0
      ? { couponDiscount: roundMoney(Number(order.couponDiscount)) }
      : {}),
    ...(Number(order.loyaltyDiscount || 0) > 0
      ? { loyaltyDiscount: roundMoney(Number(order.loyaltyDiscount)) }
      : {}),
    cashSessionId: openCash.id,
    status: 'completed',
    createdAt: timestamp,
    updatedAt: timestamp,
  });

  const acceptUpdate = {
    status: 'accepted',
    fulfillmentStatus: 'preparing',
    saleId: saleRef.id,
    cashSessionId: openCash.id,
    acceptedByUid: request.auth.uid,
    acceptedAt: timestamp,
    preparingAt: timestamp,
    updatedAt: timestamp,
  };
  if (order.paymentChannel === 'online' || order.paymentStatus === 'awaiting_confirmation') {
    acceptUpdate.paymentStatus = 'confirmed';
    acceptUpdate.pixConfirmedAt = timestamp;
    acceptUpdate.pixConfirmedByUid = request.auth.uid;
  }
  if (linkedCustomerId) {
    acceptUpdate.customerId = linkedCustomerId;
  }
  batch.update(orderRef, acceptUpdate);

  await batch.commit();

  // Notificação automática WhatsApp: Pedido Aceito (Plano Ultra ativo)
  const entSnap = await db().doc(`enterprises/${enterpriseId}`).get();
  if (entSnap.exists) {
    const enterprise = { id: entSnap.id, ...entSnap.data() };
    await processLoyaltyOnOrderAccept({
      firestore: db(),
      enterpriseId,
      enterprise,
      orderId,
      order,
      actorUid: request.auth.uid,
    });
    if (enterprise.nfceEnabled === true) {
      try {
        const nfceService = require('./fiscal/nfce-service');
        await nfceService.issueSaleNfceForEnterprise(db(), {
          enterpriseId,
          saleId: saleRef.id,
        });
      } catch (nfceErr) {
        console.error('acceptOnlineOrder NFC-e', nfceErr?.message || nfceErr);
      }
    }
    const store = enterprise.onlineStore || {};
    const storeSlug = store.slug || '';
    const storeName = String(enterprise.tradeName || enterprise.name || '');
    const trackLink = storeSlug
      ? `https://app.ds3i.com.br/p/${storeSlug}/order/${orderId}`
      : '';
    await dispatchEnterpriseWhatsappEvent({
      enterpriseId,
      enterprise,
      event: 'orderAccepted',
      recipientPhone: order.customerPhone,
      orderId,
      saleId: saleRef.id,
      vars: {
        cliente: order.customerName || 'Cliente',
        codigo: order.code || orderId,
        loja: storeName,
        tempo: Number(store.estimatedMinutes || 40),
        link: trackLink,
      },
    });
  }

  return { saleId: saleRef.id };
});

exports.rejectOnlineOrder = onCall(async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const orderId = String(request.data?.orderId || '').trim();
  if (!enterpriseId || !orderId) {
    throw new HttpsError('invalid-argument', 'enterpriseId and orderId required');
  }
  assertTenantPosAccess(request, enterpriseId);

  const orderRef = db().doc(`enterprises/${enterpriseId}/onlineOrders/${orderId}`);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists) throw new HttpsError('not-found', 'Order not found');
  const orderData = orderSnap.data() || {};
  if (orderData.status !== 'pending') {
    throw new HttpsError('failed-precondition', 'Order is not pending');
  }

  const rejectedTs = nowIso();
  const update = {
    status: 'rejected',
    fulfillmentStatus: 'rejected',
    rejectedAt: rejectedTs,
    updatedAt: rejectedTs,
  };
  if (request.data?.reason != null) {
    update.rejectedReason = String(request.data.reason);
  }
  await orderRef.update(update);

  // Estorno não-bloqueante de fidelidade + Notificação automática WhatsApp: Pedido Recusado (Plano Ultra ativo)
  const entSnap = await db().doc(`enterprises/${enterpriseId}`).get();
  const enterpriseForLoyalty = entSnap.exists ? { id: entSnap.id, ...entSnap.data() } : {};
  await processLoyaltyOnOrderReject({
    firestore: db(),
    enterpriseId,
    enterprise: enterpriseForLoyalty,
    orderId,
    order: orderData,
    actorUid: request.auth.uid,
  });
  if (entSnap.exists) {
    const enterprise = { id: entSnap.id, ...entSnap.data() };
    const storeName = String(enterprise.tradeName || enterprise.name || '');
    await dispatchEnterpriseWhatsappEvent({
      enterpriseId,
      enterprise,
      event: 'orderRejected',
      recipientPhone: orderData.customerPhone,
      orderId,
      vars: {
        cliente: orderData.customerName || 'Cliente',
        codigo: orderData.code || orderId,
        loja: storeName,
        motivo: update.rejectedReason ? `\n\n*Motivo:* ${update.rejectedReason}` : '',
      },
    });
  }
});

function phoneDigits(val) {
  return domainPhoneDigits(val);
}

function phonesMatch(a, b) {
  const da = phoneDigits(a);
  const dbVal = phoneDigits(b);
  if (da.length < 10 || dbVal.length < 10) return false;
  if (da === dbVal) return true;
  // Match ignoring country code 55 prefix
  const tailA = da.slice(-11);
  const tailB = dbVal.slice(-11);
  if (tailA === tailB) return true;
  return da.slice(-10) === dbVal.slice(-10);
}

function mintClaimToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function callerIp(request) {
  const forwarded = String(request.rawRequest?.headers?.['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  return forwarded || String(request.rawRequest?.ip || '0.0.0.0');
}

async function assertPublicTableRateLimit({ ip, slug, kind }) {
  const windowMs = kind === 'claim' ? 10 * 60 * 1000 : 60 * 1000;
  const max = kind === 'claim' ? 8 : 40;
  const windowId = Math.floor(Date.now() / windowMs);
  const id = `${kind}_${slug}_${ip}_${windowId}`.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 700);
  const ref = db().doc(`publicCallableRateLimits/${id}`);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count = Number(snap.data()?.count || 0) + 1;
    if (count > max) {
      throw new HttpsError('resource-exhausted', 'Muitas tentativas. Aguarde e tente de novo.');
    }
    tx.set(ref, { count, kind, slug, updatedAt: new Date().toISOString() }, { merge: true });
  });
}

async function resolvePublicTableByCode(enterpriseId, rawTableCode) {
  const tablesSnap = await db()
    .collection(`enterprises/${enterpriseId}/tables`)
    .where('active', '==', true)
    .get();

  return (
    tablesSnap.docs.find((d) => {
      const td = d.data() || {};
      return (
        normalizeStoreSlug(td.qrCodeSlug || '') === rawTableCode ||
        normalizeStoreSlug(`mesa-${td.number || ''}`) === rawTableCode ||
        normalizeStoreSlug(td.number || '') === rawTableCode
      );
    }) || null
  );
}

async function resolveEnterpriseBySlug(rawSlug) {
  const slug = normalizeStoreSlug(rawSlug);
  if (!slug) throw new HttpsError('invalid-argument', 'slug required');
  const indexSnap = await db().doc(`publicStoreIndex/${slug}`).get();
  if (!indexSnap.exists) throw new HttpsError('not-found', 'Store not found');
  const enterpriseId = String(indexSnap.data()?.enterpriseId || '');
  if (!enterpriseId) throw new HttpsError('not-found', 'Store not found');
  const entSnap = await db().doc(`enterprises/${enterpriseId}`).get();
  if (!entSnap.exists) throw new HttpsError('not-found', 'Enterprise not found');
  return { enterpriseId, enterprise: entSnap.data() || {} };
}

function mapPublicOrderSummary(id, data, enterprise) {
  const status = String(data.status || 'pending');
  // Aceite operacional já envia à cozinha: legado `accepted` → `preparing` no tracker público.
  let fulfillmentStatus = String(
    data.fulfillmentStatus || (status === 'accepted' ? 'preparing' : status)
  );
  if (fulfillmentStatus === 'accepted') {
    fulfillmentStatus = 'preparing';
  }
  const store = enterprise.onlineStore || {};
  return {
    id,
    code: String(data.code || ''),
    status,
    fulfillmentStatus,
    customerName: String(data.customerName || ''),
    customerPhone: String(data.customerPhone || ''),
    customerAddress: data.customerAddress != null ? String(data.customerAddress) : undefined,
    deliveryType:
      data.deliveryType === 'delivery' || data.deliveryType === 'table'
        ? data.deliveryType
        : 'pickup',
    deliveryFee: Number(data.deliveryFee || 0),
    paymentMethod: String(data.paymentMethod || 'cash'),
    paymentChannel: data.paymentChannel === 'online' ? 'online' : 'on_delivery',
    paymentStatus: String(
      data.paymentStatus || (data.paymentChannel === 'online' ? 'awaiting_confirmation' : 'pay_on_delivery')
    ),
    pixKey: store.pixKey != null ? String(store.pixKey) : undefined,
    pixMerchantName:
      store.pixMerchantName != null
        ? String(store.pixMerchantName)
        : String(enterprise.tradeName || enterprise.name || ''),
    pixMerchantCity:
      store.pixMerchantCity != null
        ? String(store.pixMerchantCity)
        : String(enterprise.city || 'BRASIL'),
    items: Array.isArray(data.items)
      ? data.items.map((item) => ({
          ...item,
          ...(typeof item?.baseUnitPrice === 'number' ? { baseUnitPrice: item.baseUnitPrice } : {}),
          ...(Array.isArray(item?.complements) && item.complements.length > 0
            ? { complements: item.complements }
            : {}),
        }))
      : [],
    subtotal: Number(data.subtotal || 0),
    total: Number(data.total || 0),
    notes: data.notes != null ? String(data.notes) : undefined,
    rejectedReason: data.rejectedReason != null ? String(data.rejectedReason) : undefined,
    scheduledFor: data.scheduledFor ? String(data.scheduledFor) : undefined,
    createdAt: String(data.createdAt || ''),
    updatedAt: String(data.updatedAt || ''),
    storeName: String(enterprise.tradeName || enterprise.name || ''),
    whatsapp: store.whatsapp != null ? String(store.whatsapp) : undefined,
    googleReviewUrl: store.googleReviewUrl != null ? String(store.googleReviewUrl) : undefined,
  };
}

exports.lookupPublicCustomerByPhone = onCall(async (request) => {
  const { enterpriseId } = await resolveEnterpriseBySlug(request.data?.slug);
  const digits = phoneDigits(request.data?.phone);
  if (digits.length < 10) {
    return { found: false };
  }

  // 1. Check ERP customers collection
  const customersSnap = await db()
    .collection(`enterprises/${enterpriseId}/customers`)
    .where('active', '==', true)
    .get();

  const matchedCustomer = customersSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .find((c) => phonesMatch(c.phone || c.whatsapp, digits));

  if (matchedCustomer) {
    return {
      found: true,
      customer: {
        name: String(matchedCustomer.name || ''),
        phone: String(matchedCustomer.phone || matchedCustomer.whatsapp || ''),
        cep: String(matchedCustomer.zipCode || matchedCustomer.cep || ''),
        street: String(matchedCustomer.address || matchedCustomer.street || ''),
        number: String(matchedCustomer.addressNumber || matchedCustomer.number || ''),
        complement: String(matchedCustomer.complement || ''),
        neighborhood: String(matchedCustomer.neighborhood || ''),
        city: String(matchedCustomer.city || ''),
        state: String(matchedCustomer.state || ''),
      },
    };
  }

  // 2. Fallback: check most recent online order from this phone
  const ordersSnap = await db()
    .collection(`enterprises/${enterpriseId}/onlineOrders`)
    .orderBy('createdAt', 'desc')
    .limit(100)
    .get();

  const matchedOrder = ordersSnap.docs
    .map((d) => d.data() || {})
    .find((o) => phonesMatch(o.customerPhoneDigits || o.customerPhone, digits));

  if (matchedOrder) {
    const addr = matchedOrder.customerAddressFields || {};
    return {
      found: true,
      customer: {
        name: String(matchedOrder.customerName || ''),
        phone: String(matchedOrder.customerPhone || ''),
        cep: String(addr.cep || ''),
        street: String(addr.street || ''),
        number: String(addr.number || ''),
        complement: String(addr.complement || ''),
        neighborhood: String(addr.neighborhood || ''),
        city: String(addr.city || ''),
        state: String(addr.state || ''),
      },
    };
  }

  return { found: false };
});

exports.listPublicOrdersByPhone = onCall(LOW_CPU_CALLABLE_OPTS, async (request) => {
  const { enterpriseId, enterprise } = await resolveEnterpriseBySlug(request.data?.slug);
  const digits = phoneDigits(request.data?.phone);
  if (digits.length < 10) {
    throw new HttpsError('invalid-argument', 'Informe um telefone válido com DDD');
  }
  const requestedFirstName = normalizeFirstName(request.data?.firstName || '');

  const snap = await db()
    .collection(`enterprises/${enterpriseId}/onlineOrders`)
    .orderBy('createdAt', 'desc')
    .limit(150)
    .get();

  const matchedDocs = snap.docs.filter((d) => {
    const data = d.data() || {};
    if (!phonesMatch(data.customerPhoneDigits || data.customerPhone, digits)) {
      return false;
    }
    if (requestedFirstName) {
      const orderFirstName = normalizeFirstName(data.customerName || '');
      if (!orderFirstName) return false;
      return orderFirstName === requestedFirstName;
    }
    return true;
  });

  const latestOrders = matchedDocs
    .slice(0, 5)
    .map((d) => mapPublicOrderSummary(d.id, d.data() || {}, enterprise));

  const matchedCustomerName = latestOrders[0]?.customerName || undefined;

  return { orders: latestOrders, matchedCustomerName };
});

async function loadPublicTableStatus(
  enterpriseId,
  enterprise,
  rawTableCodeInput,
  rawCustomerPhone,
  rawClaimToken
) {
  const rawTableCode = normalizeStoreSlug(rawTableCodeInput || '');
  if (!rawTableCode) {
    throw new HttpsError('invalid-argument', 'tableCode required');
  }

  const matchedTableDoc = await resolvePublicTableByCode(enterpriseId, rawTableCode);

  if (!matchedTableDoc) {
    throw new HttpsError('not-found', 'Table not found');
  }

  const tableData = matchedTableDoc.data() || {};
  const store = enterprise?.onlineStore || {};
  const rawPendingAlert =
    tableData.pendingAlert &&
    typeof tableData.pendingAlert === 'object' &&
    tableData.pendingAlert.id
      ? {
          id: String(tableData.pendingAlert.id),
          type: String(tableData.pendingAlert.type || 'waiter_call'),
          createdAt: String(tableData.pendingAlert.createdAt || ''),
        }
      : null;
  const tableInfo = {
    id: matchedTableDoc.id,
    number: String(tableData.number || ''),
    label: tableData.label ? String(tableData.label) : undefined,
    area: tableData.area ? String(tableData.area) : undefined,
    qrCodeSlug: String(tableData.qrCodeSlug || rawTableCode),
    status: String(tableData.status || 'available'),
    acceptingOrders: tableData.acceptingOrders !== false,
    acceptTableOrders: store.acceptTableOrders !== false,
    pendingAlert: rawPendingAlert,
  };

  const trimmedToken = String(rawClaimToken || '').trim();
  const hasCompletePhone = isCompleteTablePhone(rawCustomerPhone);
  if (!hasCompletePhone && !trimmedToken) {
    return { table: tableInfo, session: null, orders: [] };
  }

  const openSessionsSnap = await db()
    .collection(`enterprises/${enterpriseId}/tableSessions`)
    .where('tableId', '==', matchedTableDoc.id)
    .get();

  const sessionRows = openSessionsSnap.docs
    .map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        tableId: String(data.tableId || matchedTableDoc.id),
        status: data.status,
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        claimTokenHash: data.claimTokenHash,
        claimedBy: data.claimedBy,
        orderIds: data.orderIds,
        waiterName: data.waiterName,
        openedAt: data.openedAt,
        total: data.total,
      };
    })
    .filter((s) => s.status === 'open');

  const tokenHash = trimmedToken ? hashClaimToken(trimmedToken) : '';
  const matched = matchPublicTableSession(sessionRows, {
    customerPhone: rawCustomerPhone,
    claimTokenHash: tokenHash,
  });

  if (!matched) {
    const claimableSessions = hasCompletePhone ? listClaimableSessions(sessionRows) : undefined;
    return {
      table: tableInfo,
      session: null,
      orders: [],
      ...(claimableSessions ? { claimableSessions } : {}),
    };
  }

  let claimToken;
  if (!String(matched.claimTokenHash || '').trim()) {
    claimToken = mintClaimToken();
    await db()
      .doc(`enterprises/${enterpriseId}/tableSessions/${matched.id}`)
      .update({
        claimTokenHash: hashClaimToken(claimToken),
        claimedAt: new Date().toISOString(),
        claimedBy: matched.claimedBy || (matched.customerPhone ? 'waiter' : 'customer'),
        updatedAt: new Date().toISOString(),
      });
  }

  const ordersSnap = await db()
    .collection(`enterprises/${enterpriseId}/onlineOrders`)
    .where('tableSessionId', '==', matched.id)
    .get();

  const orders = ordersSnap.docs
    .map((d) => {
      const o = d.data() || {};
      return {
        id: d.id,
        code: String(o.code || ''),
        status: String(o.status || 'accepted'),
        fulfillmentStatus: String(o.fulfillmentStatus || 'preparing'),
        requestedByType: o.requestedByType === 'waiter' ? 'waiter' : 'customer',
        waiterName: o.waiterName ? String(o.waiterName) : undefined,
        items: Array.isArray(o.items) ? o.items : [],
        subtotal: Number(o.subtotal || 0),
        total: Number(o.total || 0),
        notes: o.notes ? String(o.notes) : undefined,
        createdAt: String(o.createdAt || ''),
        updatedAt: String(o.updatedAt || ''),
      };
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const computedTotal = roundMoney(
    orders.length > 0 ? orders.reduce((acc, o) => acc + o.total, 0) : Number(matched.total || 0)
  );

  return {
    table: tableInfo,
    session: {
      id: matched.id,
      status: 'open',
      customerName: matched.customerName ? String(matched.customerName) : undefined,
      customerPhone: matched.customerPhone ? String(matched.customerPhone) : undefined,
      waiterName: matched.waiterName ? String(matched.waiterName) : undefined,
      subtotal: computedTotal,
      total: computedTotal,
      openedAt: String(matched.openedAt || ''),
    },
    orders,
    ...(claimToken ? { claimToken } : {}),
  };
}

async function handleClaimTableSession(enterpriseId, enterprise, data) {
  const rawTableCode = normalizeStoreSlug(data?.tableCode || '');
  const sessionId = String(data?.sessionId || '').trim();
  const customerName = String(data?.customerName || '').trim();
  const customerPhone = normalizeNationalPhone(data?.customerPhone);
  if (!rawTableCode || !sessionId) {
    throw new HttpsError('invalid-argument', 'tableCode and sessionId required');
  }

  const matchedTableDoc = await resolvePublicTableByCode(enterpriseId, rawTableCode);
  if (!matchedTableDoc) {
    throw new HttpsError('not-found', 'Table not found');
  }
  const tableId = matchedTableDoc.id;
  const sessRef = db().doc(`enterprises/${enterpriseId}/tableSessions/${sessionId}`);
  const claimToken = mintClaimToken();
  const claimTokenHash = hashClaimToken(claimToken);

  const txResult = await db().runTransaction(async (tx) => {
    const openSnap = await tx.get(
      db().collection(`enterprises/${enterpriseId}/tableSessions`).where('tableId', '==', tableId)
    );
    const openSessions = openSnap.docs
      .map((d) => {
        const row = d.data() || {};
        return {
          id: d.id,
          ...row,
          tableId: String(row.tableId || tableId),
        };
      })
      .filter((s) => String(s.status || '') === 'open');
    const session = openSessions.find((s) => s.id === sessionId) || null;
    const verdict = evaluateClaimAttempt({
      session,
      tableId,
      customerName,
      customerPhone,
      openSessions,
    });
    if (!verdict.ok) {
      if (verdict.code === 'phone-owns-other') {
        return { status: 'phone-owns-other' };
      }
      if (verdict.code === 'already-exists') {
        return { status: 'already-exists' };
      }
      if (verdict.code === 'not-found') {
        return { status: 'not-found' };
      }
      throw new HttpsError(verdict.code, 'Não foi possível reivindicar a comanda.');
    }
    tx.update(sessRef, {
      customerPhone,
      customerName: String(session.customerName || '').trim() || customerName,
      claimTokenHash,
      claimedAt: new Date().toISOString(),
      claimedBy: 'customer',
      updatedAt: new Date().toISOString(),
    });
    return { status: 'claimed' };
  });

  if (txResult.status === 'already-exists') {
    throw new HttpsError('already-exists', 'Não foi possível reivindicar a comanda.');
  }
  if (txResult.status === 'not-found') {
    throw new HttpsError('not-found', 'Não foi possível reivindicar a comanda.');
  }

  const owned = await loadPublicTableStatus(
    enterpriseId,
    enterprise,
    rawTableCode,
    customerPhone,
    null
  );

  if (txResult.status === 'phone-owns-other') {
    if (!owned.session) {
      throw new HttpsError('already-exists', 'Esta comanda já foi reivindicada.');
    }
    return {
      tableStatus: owned,
      ...(owned.claimToken ? { claimToken: owned.claimToken } : {}),
    };
  }

  if (txResult.status !== 'claimed' || !owned.session) {
    throw new HttpsError('already-exists', 'Esta comanda já foi reivindicada.');
  }
  return { tableStatus: owned, claimToken };
}

async function handleRequestTableAttention(enterpriseId, data) {
  const rawTableCode = normalizeStoreSlug(data?.tableCode || '');
  if (!rawTableCode) {
    throw new HttpsError('invalid-argument', 'tableCode required');
  }

  const tablesSnap = await db()
    .collection(`enterprises/${enterpriseId}/tables`)
    .where('active', '==', true)
    .get();

  const matchedTableDoc = tablesSnap.docs.find((d) => {
    const td = d.data() || {};
    return (
      normalizeStoreSlug(td.qrCodeSlug || '') === rawTableCode ||
      normalizeStoreSlug(`mesa-${td.number || ''}`) === rawTableCode ||
      normalizeStoreSlug(td.number || '') === rawTableCode
    );
  });

  if (!matchedTableDoc) {
    throw new HttpsError('not-found', 'Table not found');
  }

  const tableData = matchedTableDoc.data() || {};
  const rawType = String(data?.attentionType || 'waiter_call').trim();
  const type =
    rawType === 'bill_payment_online' || rawType === 'bill_payment_table'
      ? rawType
      : 'waiter_call';

  const openSessionsSnap = await db()
    .collection(`enterprises/${enterpriseId}/tableSessions`)
    .where('tableId', '==', matchedTableDoc.id)
    .get();

  const openSessions = openSessionsSnap.docs.filter((d) => (d.data() || {}).status === 'open');
  const rawCustomerPhone = String(data?.customerPhone || '').trim();
  const matchedSessDoc =
    openSessions.find((d) => domainPhonesMatch((d.data() || {}).customerPhone, rawCustomerPhone)) ||
    openSessions[0] ||
    null;
  const sess = matchedSessDoc ? matchedSessDoc.data() || {} : {};

  const now = new Date().toISOString();
  const rawAmount = Number(data?.amount || 0);
  const alert = {
    id: `tbl_alert_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    tableId: matchedTableDoc.id,
    tableNumber: String(tableData.number || ''),
    tableArea: tableData.area ? String(tableData.area) : null,
    sessionId: matchedSessDoc ? matchedSessDoc.id : null,
    waiterUid: sess.waiterUid
      ? String(sess.waiterUid)
      : tableData.waiterUid
        ? String(tableData.waiterUid)
        : null,
    waiterName: sess.waiterName
      ? String(sess.waiterName)
      : tableData.waiterName
        ? String(tableData.waiterName)
        : null,
    customerName: data?.customerName
      ? String(data.customerName).trim()
      : sess.customerName
        ? String(sess.customerName)
        : null,
    amount: Number.isFinite(rawAmount) && rawAmount > 0 ? roundMoney(rawAmount) : null,
    paymentMethod: data?.paymentMethod ? String(data.paymentMethod) : null,
    splitMode: data?.splitMode ? String(data.splitMode) : null,
    includeServiceFee: data?.includeServiceFee !== false,
    createdAt: now,
  };

  const tablePatch = {
    pendingAlert: alert,
    updatedAt: now,
  };
  if (
    (type === 'bill_payment_online' || type === 'bill_payment_table') &&
    tableData.status === 'occupied'
  ) {
    tablePatch.status = 'closing';
  }

  await matchedTableDoc.ref.update(tablePatch);
  sendTableAlertPush(enterpriseId, alert).catch((error) => {
    console.error('table alert push failed', error);
  });
  return { alert };
}

exports.getPublicOrderStatus = onCall(async (request) => {
  const { enterpriseId, enterprise } = await resolveEnterpriseBySlug(request.data?.slug);
  const slug = normalizeStoreSlug(request.data?.slug);
  const ip = callerIp(request);

  if (request.data?.action === 'requestTableAttention') {
    return handleRequestTableAttention(enterpriseId, request.data);
  }

  if (request.data?.action === 'claimTableSession') {
    await assertPublicTableRateLimit({ ip, slug, kind: 'claim' });
    return handleClaimTableSession(enterpriseId, enterprise, request.data);
  }

  if (request.data?.tableCode) {
    await assertPublicTableRateLimit({ ip, slug, kind: 'status' });
    const tableStatus = await loadPublicTableStatus(
      enterpriseId,
      enterprise,
      request.data.tableCode,
      request.data.customerPhone,
      request.data.claimToken
    );
    return { tableStatus };
  }

  const orderId = String(request.data?.orderId || '').trim();
  if (!orderId) throw new HttpsError('invalid-argument', 'orderId or tableCode required');

  const snap = await db().doc(`enterprises/${enterpriseId}/onlineOrders/${orderId}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Order not found');

  return { order: mapPublicOrderSummary(snap.id, snap.data() || {}, enterprise) };
});

const VALID_FULFILLMENT_STATUSES = new Set([
  'accepted',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
]);

exports.updateOnlineOrderStatus = onCall(async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const orderId = String(request.data?.orderId || '').trim();
  const fulfillmentStatus = String(request.data?.fulfillmentStatus || '').trim();

  if (!enterpriseId || !orderId || !VALID_FULFILLMENT_STATUSES.has(fulfillmentStatus)) {
    throw new HttpsError('invalid-argument', 'Invalid enterpriseId, orderId, or fulfillmentStatus');
  }
  assertTenantPosAccess(request, enterpriseId);

  const orderRef = db().doc(`enterprises/${enterpriseId}/onlineOrders/${orderId}`);
  const txResult = await db().runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) throw new HttpsError('not-found', 'Order not found');
    const orderData = orderSnap.data() || {};
    if (orderData.status !== 'accepted') {
      throw new HttpsError('failed-precondition', 'Only accepted orders can progress');
    }

    const verdict = evaluateTableFulfillmentTransition(orderData, fulfillmentStatus);
    if (!verdict.ok) {
      throw new HttpsError('failed-precondition', 'Table order cannot be delivered from this status');
    }
    if (verdict.action === 'idempotent') {
      return {
        fulfillmentStatus: 'delivered',
        orderData,
        previousFulfillment: String(orderData.fulfillmentStatus || ''),
        skipNotify: true,
      };
    }

    const stageTimestamp = nowIso();
    const stageFieldMap = {
      accepted: 'acceptedAt',
      preparing: 'preparingAt',
      ready: 'readyAt',
      out_for_delivery: 'dispatchedAt',
      delivered: 'deliveredAt',
    };
    const stageField = stageFieldMap[fulfillmentStatus];
    const statusUpdate = {
      fulfillmentStatus,
      updatedAt: stageTimestamp,
    };
    if (stageField && !orderData[stageField]) {
      statusUpdate[stageField] = stageTimestamp;
    }
    tx.update(orderRef, statusUpdate);
    return {
      fulfillmentStatus,
      orderData,
      previousFulfillment: String(orderData.fulfillmentStatus || ''),
      skipNotify: false,
    };
  });

  if (!txResult.skipNotify) {
    const eventMap = {
      preparing: 'orderPreparing',
      out_for_delivery: 'orderOutForDelivery',
      delivered: 'orderDelivered',
    };
    const waEvent = eventMap[fulfillmentStatus];
    const orderData = txResult.orderData || {};
    if (waEvent && orderData.customerPhone) {
      const entSnap = await db().doc(`enterprises/${enterpriseId}`).get();
      if (entSnap.exists) {
        const enterprise = { id: entSnap.id, ...entSnap.data() };
        const store = enterprise.onlineStore || {};
        const storeName = String(enterprise.tradeName || enterprise.name || '');
        const statusEntrega =
          orderData.deliveryType === 'delivery'
            ? 'Seu pedido *saiu para entrega*! Fique atento ao entregador.'
            : 'Seu pedido está *pronto para retirada no balcão*!';
        const avaliacao = store.googleReviewUrl
          ? `\n\n⭐ Gostou? Avalie nossa loja:\n${store.googleReviewUrl}`
          : '';

        await dispatchEnterpriseWhatsappEvent({
          enterpriseId,
          enterprise,
          event: waEvent,
          recipientPhone: orderData.customerPhone,
          orderId,
          vars: {
            cliente: orderData.customerName || 'Cliente',
            codigo: orderData.code || orderId,
            loja: storeName,
            statusEntrega,
            avaliacao,
          },
        });
      }
    }
  }

  if (
    !txResult.skipNotify &&
    shouldSendKitchenReadyPush(txResult.orderData, txResult.previousFulfillment, fulfillmentStatus)
  ) {
    sendKitchenReadyPush(enterpriseId, { id: orderId, ...txResult.orderData }).catch((error) => {
      console.error('kitchen ready push failed', error);
    });
  }

  return { fulfillmentStatus: txResult.fulfillmentStatus };
});

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildFallbackStoreDescription(storeName, enterprise, store, categories) {
  const modes = [];
  if (store.acceptDelivery !== false) modes.push('Delivery');
  if (store.acceptPickup !== false) modes.push('Retirada no balcão');
  const cityPart = [enterprise.city, enterprise.state].filter(Boolean).join(' - ');
  const catPart = categories.length ? ` Confira: ${categories.slice(0, 4).join(', ')}.` : '';
  return `Faça seu pedido online em ${storeName}${cityPart ? ` (${cityPart})` : ''}.${
    modes.length ? ` ${modes.join(' e ')}.` : ''
  }${catPart}`.trim();
}

exports.publicStoreShareMeta = onRequest({ cors: true }, async (req, res) => {
  try {
    const pathMatch = String(req.path || '').match(/\/p\/([^/?#]+)/);
    const rawSlug = req.query.slug || (pathMatch ? pathMatch[1] : '');
    const slug = normalizeStoreSlug(rawSlug);
    if (!slug) {
      res.status(400).send('Missing store slug');
      return;
    }

    const indexSnap = await db().doc(`publicStoreIndex/${slug}`).get();
    if (!indexSnap.exists) {
      res.status(404).send('Store not found');
      return;
    }

    const enterpriseId = String(indexSnap.data()?.enterpriseId || '');
    const entSnap = await db().doc(`enterprises/${enterpriseId}`).get();
    if (!entSnap.exists) {
      res.status(404).send('Enterprise not found');
      return;
    }

    const enterprise = entSnap.data() || {};
    const store = enterprise.onlineStore || {};
    const storeName = String(enterprise.tradeName || enterprise.name || slug);

    const productsSnap = await db().collection(`enterprises/${enterpriseId}/products`).get();
    const products = productsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter(
        (p) =>
          p.active !== false &&
          p.showOnline === true &&
          (p.type === 'finished' || p.type !== 'raw' || Number(p.salePrice || 0) > 0)
      );

    const categories = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    const description =
      (store.description && String(store.description).trim()) ||
      buildFallbackStoreDescription(storeName, enterprise, store, categories);

    const ogImage = store.bannerUrl || store.logoUrl || enterprise.logoUrl || '';
    const targetOrigin =
      typeof req.query.target === 'string' && /^https?:\/\//i.test(req.query.target)
        ? req.query.target.replace(/\/+$/, '')
        : '';
    const canonicalUrl = targetOrigin ? `${targetOrigin}/p/${slug}` : `https://${req.hostname}/p/${slug}`;

    const jsonLd = buildStoreMenuJsonLd({
      storeName,
      description,
      canonicalUrl,
      ogImage,
      logoUrl: store.logoUrl,
      whatsapp: store.whatsapp,
      address: {
        street: enterprise.address,
        number: enterprise.addressNumber || enterprise.number,
        city: enterprise.city,
        state: enterprise.state,
        zipCode: enterprise.zipCode,
      },
      openingHours: store.openingHours,
      products,
      isOpen: store.enabled === true,
    });

    const title = `${storeName} — Cardápio Online e Delivery`;
    const aiAlternateLink =
      store.enabled === true && store.aiDiscoveryEnabled !== false
        ? `\n  <link rel="alternate" type="text/markdown" href="${escapeHtmlAttr(canonicalUrl)}/llms.txt" title="Cardápio estruturado para IA" />`
        : '';
    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtmlAttr(title)}</title>
  <meta name="description" content="${escapeHtmlAttr(description)}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />${aiAlternateLink}
  <meta property="og:type" content="website" />
  <meta property="og:locale" content="pt_BR" />
  <meta property="og:site_name" content="${escapeHtmlAttr(storeName)}" />
  <meta property="og:title" content="${escapeHtmlAttr(title)}" />
  <meta property="og:description" content="${escapeHtmlAttr(description)}" />
  <meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />
  ${
    ogImage
      ? `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />
  <meta property="og:image:secure_url" content="${escapeHtmlAttr(ogImage)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="${escapeHtmlAttr(storeName)}" />`
      : ''
  }
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtmlAttr(title)}" />
  <meta name="twitter:description" content="${escapeHtmlAttr(description)}" />
  ${ogImage ? `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />` : ''}
  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>
  ${
    targetOrigin
      ? `<meta http-equiv="refresh" content="0;url=${escapeHtmlAttr(canonicalUrl)}" />
  <script>window.location.replace(${JSON.stringify(canonicalUrl)});</script>`
      : ''
  }
</head>
<body>
  <h1>${escapeHtmlAttr(storeName)}</h1>
  <p>${escapeHtmlAttr(description)}</p>
  <p><a href="${escapeHtmlAttr(canonicalUrl)}">Abrir cardápio online</a></p>
</body>
</html>`;

    res.set('Cache-Control', 'public, max-age=300, s-maxage=600');
    res.status(200).type('text/html; charset=utf-8').send(html);
  } catch (err) {
    console.error('publicStoreShareMeta error:', err);
    res.status(500).send('Internal error');
  }
});

/**
 * Backfill: registra clientes a partir de vendas e pedidos online existentes.
 * Para cada telefone único em `sales` (e `onlineOrders` sem venda vinculada),
 * cria um documento em `customers` quando ainda não existir e preenche `customerId`
 * nas vendas correspondentes. Apenas admin/gestor da empresa.
 */
exports.backfillCustomersFromSales = onCall(
  { maxInstances: 2, memory: '256MiB', concurrency: 1 },
  async (request) => {
    const enterpriseId = String(request.data?.enterpriseId || '').trim();
    if (!enterpriseId) {
      throw new HttpsError('invalid-argument', 'enterpriseId is required');
    }
    assertTenantAdminOrGestor(request, enterpriseId);

    const firestore = db();
    const nowIso = new Date().toISOString();

    // 1. Vendas com telefone de cliente
    const salesSnap = await firestore
      .collection(`enterprises/${enterpriseId}/sales`)
      .get();
    const sales = salesSnap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));

    // 2. Pedidos online (para clientes que ainda não viraram venda)
    const ordersSnap = await firestore
      .collection(`enterprises/${enterpriseId}/onlineOrders`)
      .get();
    const orders = ordersSnap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));

    // Agrupar por telefone normalizado
    const byPhone = new Map();
    const addEntry = (type, id, entry) => {
      const phone = normalizeCustomerPhone(entry.customerPhoneDigits || entry.customerPhone);
      if (!phone || phone.length < 10) return;
      const name = String(entry.customerName || '').trim() || 'Cliente';
      if (!byPhone.has(phone)) {
        byPhone.set(phone, {
          phone,
          name,
          sales: [],
          orders: [],
          address: entry.customerAddressFields || entry.customerAddress || undefined,
        });
      }
      const group = byPhone.get(phone);
      if (type === 'sale') group.sales.push({ id, ...entry });
      else group.orders.push({ id, ...entry });
      if (entry.customerAddressFields && typeof entry.customerAddressFields === 'object') {
        group.address = entry.customerAddressFields;
      }
    };

    sales.forEach((s) => addEntry('sale', s.id, s));
    orders.forEach((o) => addEntry('order', o.id, o));

    const customerRefBase = firestore.collection(`enterprises/${enterpriseId}/customers`);
    let customersCreated = 0;
    let salesUpdated = 0;

    // Processar cada grupo sequencialmente para evitar conflitos de escrita
    for (const [phone, group] of byPhone) {
      // Verificar se já existe customer com este telefone (dígitos ou máscara antiga)
      const existingDoc = await findCustomerDocByPhone(firestore, enterpriseId, phone);

      let customerId;
      if (existingDoc) {
        customerId = existingDoc.id;
        // Atualizar nome/endereço se estiverem faltando
        const existingData = existingDoc.data() || {};
        const addr = group.address || {};
        const addrFields =
          typeof addr === 'object' && addr !== null
            ? addr
            : { street: String(addr || '') };
        const missingAddress = !(
          existingData.zipCode ||
          existingData.address ||
          existingData.addressNumber ||
          existingData.neighborhood ||
          existingData.city
        );
        const existingPhone = normalizeCustomerPhone(existingData.phone);
        const needUpdate =
          (!existingData.name && group.name) ||
          (missingAddress && group.address) ||
          existingPhone.length < 10;
        if (needUpdate) {
          await existingDoc.ref.update({
            name: existingData.name || group.name,
            phone: existingPhone.length >= 10 ? existingData.phone : phone,
            ...(missingAddress
              ? {
                  zipCode: optStr(addrFields.cep || addrFields.zipCode) || undefined,
                  address: optStr(addrFields.street) || undefined,
                  addressNumber: optStr(addrFields.number) || undefined,
                  complement: optStr(addrFields.complement) || undefined,
                  neighborhood: optStr(addrFields.neighborhood) || undefined,
                  city: optStr(addrFields.city) || undefined,
                  state: optStr(addrFields.state) || undefined,
                }
              : {}),
            updatedAt: nowIso,
          });
        }
      } else {
        const addr = group.address || {};
        const addrFields =
          typeof addr === 'object' && addr !== null
            ? addr
            : { street: String(addr || ''), number: '', complement: '', neighborhood: '', city: '', state: '', zipCode: '' };
        const customerRef = customerRefBase.doc();
        await customerRef.set({
          name: group.name,
          phone,
          zipCode: optStr(addrFields.cep || addrFields.zipCode) || undefined,
          address: optStr(addrFields.street) || undefined,
          addressNumber: optStr(addrFields.number) || undefined,
          complement: optStr(addrFields.complement) || undefined,
          neighborhood: optStr(addrFields.neighborhood) || undefined,
          city: optStr(addrFields.city) || undefined,
          state: optStr(addrFields.state) || undefined,
          creditLimit: 0,
          currentDebt: 0,
          active: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        customerId = customerRef.id;
        customersCreated += 1;
      }

      // Atualizar vendas deste grupo com customerId
      const batch = firestore.batch();
      let batchCount = 0;
      for (const sale of group.sales) {
        if (sale.customerId) continue;
        batch.update(firestore.doc(`enterprises/${enterpriseId}/sales/${sale.id}`), {
          customerId,
          updatedAt: nowIso,
        });
        batchCount += 1;
        if (batchCount >= 500) {
          await batch.commit();
          salesUpdated += batchCount;
          batchCount = 0;
        }
      }
      if (batchCount > 0) {
        await batch.commit();
        salesUpdated += batchCount;
      }
    }

    return {
      ok: true,
      enterpriseId,
      customersCreated,
      salesUpdated,
      totalPhones: byPhone.size,
    };
  }
);
