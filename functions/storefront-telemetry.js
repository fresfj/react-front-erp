const { getFirestore, FieldValue } = require('firebase-admin/firestore');

// ----------------------------------------------------------------------

const MAX_EVENTS_PER_BATCH = 50;
const MAX_QTY_PER_EVENT = 99;
const PRODUCT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SLUG_RE = /^[a-z0-9-]{2,80}$/;

function getBrazilDateKey(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function sanitizeSlug(raw) {
  const normalized = String(raw || '')
    .trim()
    .toLowerCase();
  return SLUG_RE.test(normalized) ? normalized : '';
}

function sanitizeProductId(raw) {
  const str = String(raw || '').trim();
  return PRODUCT_ID_RE.test(str) ? str : '';
}

function aggregateStorefrontEvents(rawEvents) {
  const events = Array.isArray(rawEvents) ? rawEvents.slice(0, MAX_EVENTS_PER_BATCH) : [];

  const totals = {
    menuViews: 0,
    uniqueSessions: 0,
    productViews: 0,
    addToCartCount: 0,
    checkoutStarts: 0,
    ordersPlaced: 0,
  };

  /** @type {Record<string, { views: number; addToCart: number; qtyAdded: number; orders: number }>} */
  const products = {};
  let acceptedCount = 0;

  function ensureProduct(pid) {
    if (!products[pid]) {
      products[pid] = { views: 0, addToCart: 0, qtyAdded: 0, orders: 0 };
    }
    return products[pid];
  }

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    const type = String(ev.type || '').trim();

    if (type === 'menu_view') {
      totals.menuViews += 1;
      if (ev.isNewSession === true) {
        totals.uniqueSessions += 1;
      }
      acceptedCount += 1;
    } else if (type === 'product_view') {
      const pid = sanitizeProductId(ev.productId);
      if (!pid) continue;
      totals.productViews += 1;
      ensureProduct(pid).views += 1;
      acceptedCount += 1;
    } else if (type === 'add_to_cart') {
      const pid = sanitizeProductId(ev.productId);
      if (!pid) continue;
      const rawQty = Math.floor(Number(ev.qty ?? 1));
      const qty = Number.isFinite(rawQty) ? Math.min(MAX_QTY_PER_EVENT, Math.max(1, rawQty)) : 1;
      totals.addToCartCount += 1;
      const entry = ensureProduct(pid);
      entry.addToCart += 1;
      entry.qtyAdded += qty;
      acceptedCount += 1;
    } else if (type === 'checkout_start') {
      totals.checkoutStarts += 1;
      acceptedCount += 1;
    }
  }

  return {
    acceptedCount,
    totals,
    products,
  };
}

function buildDailyIncrementPayload(
  aggregation,
  dateKey,
  nowIso,
  incrementFn = (n) => FieldValue.increment(n)
) {
  const payload = {
    date: dateKey,
    updatedAt: nowIso,
  };

  const { totals, products } = aggregation;
  if (totals.menuViews > 0) payload.menuViews = incrementFn(totals.menuViews);
  if (totals.uniqueSessions > 0) payload.uniqueSessions = incrementFn(totals.uniqueSessions);
  if (totals.productViews > 0) payload.productViews = incrementFn(totals.productViews);
  if (totals.addToCartCount > 0) payload.addToCartCount = incrementFn(totals.addToCartCount);
  if (totals.checkoutStarts > 0) payload.checkoutStarts = incrementFn(totals.checkoutStarts);
  if (totals.ordersPlaced > 0) payload.ordersPlaced = incrementFn(totals.ordersPlaced);

  const productEntries = Object.entries(products || {});
  if (productEntries.length > 0) {
    payload.products = {};
    for (const [pid, metrics] of productEntries) {
      const prodPatch = {};
      if (metrics.views > 0) prodPatch.views = incrementFn(metrics.views);
      if (metrics.addToCart > 0) prodPatch.addToCart = incrementFn(metrics.addToCart);
      if (metrics.qtyAdded > 0) prodPatch.qtyAdded = incrementFn(metrics.qtyAdded);
      if (metrics.orders > 0) prodPatch.orders = incrementFn(metrics.orders);
      if (Object.keys(prodPatch).length > 0) {
        payload.products[pid] = prodPatch;
      }
    }
    if (Object.keys(payload.products).length === 0) {
      delete payload.products;
    }
  }

  return payload;
}

async function recordOrderPlacedTelemetry(db, enterpriseId, items, date = new Date()) {
  if (!enterpriseId) return;
  const dateKey = getBrazilDateKey(date);
  const nowIso = date.toISOString();

  const products = {};
  const seenProductIds = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    const pid = sanitizeProductId(item?.productId);
    if (!pid || seenProductIds.has(pid)) continue;
    seenProductIds.add(pid);
    products[pid] = { views: 0, addToCart: 0, qtyAdded: 0, orders: 1 };
  }

  const payload = buildDailyIncrementPayload(
    {
      acceptedCount: 1,
      totals: {
        menuViews: 0,
        uniqueSessions: 0,
        productViews: 0,
        addToCartCount: 0,
        checkoutStarts: 0,
        ordersPlaced: 1,
      },
      products,
    },
    dateKey,
    nowIso
  );

  await db
    .doc(`enterprises/${enterpriseId}/storefrontAnalyticsDaily/${dateKey}`)
    .set(payload, { merge: true });
}

const handlers = {
  /**
   * Public action routed via erpActions (no auth required).
   * Validates slug against publicStoreIndex and increments daily counters.
   */
  trackStorefrontEvents: async (request) => {
    const slug = sanitizeSlug(request.data?.slug);
    if (!slug) {
      return { ok: false, skipped: true, reason: 'invalid_slug' };
    }

    const aggregation = aggregateStorefrontEvents(request.data?.events);
    if (aggregation.acceptedCount === 0) {
      return { ok: true, accepted: 0 };
    }

    const db = getFirestore();
    const indexSnap = await db.doc(`publicStoreIndex/${slug}`).get();
    if (!indexSnap.exists) {
      return { ok: false, skipped: true, reason: 'store_not_found' };
    }

    const enterpriseId = String(indexSnap.data()?.enterpriseId || '').trim();
    if (!enterpriseId) {
      return { ok: false, skipped: true, reason: 'enterprise_missing' };
    }

    const now = new Date();
    const dateKey = getBrazilDateKey(now);
    const payload = buildDailyIncrementPayload(aggregation, dateKey, now.toISOString());

    await db
      .doc(`enterprises/${enterpriseId}/storefrontAnalyticsDaily/${dateKey}`)
      .set(payload, { merge: true });

    return { ok: true, accepted: aggregation.acceptedCount, date: dateKey };
  },
};

module.exports = {
  handlers,
  sanitizeSlug,
  getBrazilDateKey,
  sanitizeProductId,
  aggregateStorefrontEvents,
  buildDailyIncrementPayload,
  recordOrderPlacedTelemetry,
};
