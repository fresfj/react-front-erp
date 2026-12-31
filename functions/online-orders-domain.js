// ----------------------------------------------------------------------
// Shared Online-Order, Index Summary & Schema.org Domain Helpers
// ----------------------------------------------------------------------

const crypto = require('crypto');

const SCHEMA_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function roundMoney(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function computeEffectiveProductPrice(product) {
  const basePrice = Math.max(0, roundMoney(Number(product?.salePrice || 0)));
  const rawDiscount = Math.max(0, Number(product?.discountValue || 0));
  if (product?.promoActive !== true || rawDiscount <= 0 || basePrice <= 0) {
    return { basePrice, effectivePrice: basePrice };
  }
  const type = product?.discountType === 'fixed' ? 'fixed' : 'percent';
  const discountAmount =
    type === 'percent'
      ? roundMoney((basePrice * Math.min(100, rawDiscount)) / 100)
      : roundMoney(Math.min(basePrice, rawDiscount));
  return {
    basePrice,
    effectivePrice: Math.max(0, roundMoney(basePrice - discountAmount)),
  };
}

function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeAiDiscoveryFlags(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    aiDiscoveryEnabled: src.aiDiscoveryEnabled !== false,
    mcpOrderingEnabled: src.mcpOrderingEnabled !== false,
  };
}

function resolveDeliveryFeeFrom(onlineStore, enterprise) {
  const area = onlineStore?.deliveryArea;
  if (area && area.mode === 'radius' && Array.isArray(area.radiusTiers)) {
    const fees = area.radiusTiers
      .filter((t) => t && t.active !== false)
      .map((t) => Number(t.fee || 0))
      .filter((n) => Number.isFinite(n) && n >= 0);
    if (fees.length > 0) return roundMoney(Math.min(...fees));
  }
  if (area && area.mode === 'neighborhood' && Array.isArray(area.neighborhoods)) {
    const fees = area.neighborhoods
      .filter((n) => n && n.active !== false)
      .map((n) => Number(n.fee || 0))
      .filter((n) => Number.isFinite(n) && n >= 0);
    if (fees.length > 0) return roundMoney(Math.min(...fees));
  }
  return Math.max(0, roundMoney(onlineStore?.defaultDeliveryFee ?? enterprise?.defaultDeliveryFee ?? 0));
}

function buildPublicStoreIndexSummary({
  enterpriseId,
  slug,
  enterprise = {},
  onlineStore = {},
  products = [],
  updatedAt = new Date().toISOString(),
}) {
  const storeName = String(enterprise.tradeName || enterprise.name || slug).trim();
  const flags = sanitizeAiDiscoveryFlags(onlineStore);

  const visibleProducts = (Array.isArray(products) ? products : []).filter(
    (p) =>
      p &&
      p.active !== false &&
      p.showOnline === true &&
      (p.type === 'finished' || p.type !== 'raw' || Number(p.salePrice || 0) > 0)
  );

  const categories = Array.from(
    new Set(
      visibleProducts
        .map((p) => String(p.category || '').trim())
        .filter(Boolean)
    )
  ).slice(0, 12);

  const sortedForTop = [...visibleProducts].sort((a, b) => {
    const featDiff = Number(Boolean(b.featured)) - Number(Boolean(a.featured));
    if (featDiff !== 0) return featDiff;
    return String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');
  });

  const topProducts = sortedForTop.slice(0, 10).map((p) => {
    const { effectivePrice } = computeEffectiveProductPrice(p);
    return {
      name: String(p.name || '').trim().slice(0, 100),
      price: effectivePrice,
      ...(p.category ? { category: String(p.category).trim().slice(0, 60) } : {}),
    };
  });

  const city = enterprise.city ? String(enterprise.city).trim() : '';
  const state = enterprise.state ? String(enterprise.state).trim() : '';
  const neighborhood = enterprise.neighborhood ? String(enterprise.neighborhood).trim() : '';
  const description = onlineStore.description ? String(onlineStore.description).trim().slice(0, 260) : '';
  const logoUrl = onlineStore.logoUrl || enterprise.logoUrl || '';

  const summary = {
    enterpriseId: String(enterpriseId),
    slug: String(slug),
    enabled: onlineStore.enabled === true,
    aiDiscoveryEnabled: flags.aiDiscoveryEnabled,
    mcpOrderingEnabled: flags.mcpOrderingEnabled,
    storeName,
    storeNameNormalized: normalizeSearchText(storeName),
    categories,
    topProducts,
    acceptDelivery: onlineStore.acceptDelivery !== false,
    acceptPickup: onlineStore.acceptPickup !== false,
    minOrderAmount: Math.max(0, roundMoney(onlineStore.minOrderAmount || 0)),
    deliveryFeeFrom: resolveDeliveryFeeFrom(onlineStore, enterprise),
    updatedAt,
  };

  if (description) summary.description = description;
  if (city) {
    summary.city = city;
    summary.cityNormalized = normalizeSearchText(city);
  }
  if (state) summary.state = state;
  if (neighborhood) summary.neighborhood = neighborhood;
  if (logoUrl) summary.logoUrl = String(logoUrl);

  return summary;
}

function buildStoreMenuJsonLd({
  storeName,
  description,
  canonicalUrl,
  ogImage,
  logoUrl,
  whatsapp,
  address,
  openingHours = [],
  products = [],
  isOpen = true,
}) {
  const openingHoursSpecification = (Array.isArray(openingHours) ? openingHours : [])
    .filter((h) => h && !h.closed && h.open && h.close)
    .map((h) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: SCHEMA_DAYS[Number(h.day)] || 'Monday',
      opens: String(h.open),
      closes: String(h.close),
    }));

  const grouped = new Map();
  (Array.isArray(products) ? products : []).slice(0, 80).forEach((p) => {
    const sectionName = String(p.category || 'Cardápio').trim() || 'Cardápio';
    if (!grouped.has(sectionName)) grouped.set(sectionName, []);
    const { effectivePrice } = computeEffectiveProductPrice(p);
    grouped.get(sectionName).push({
      '@type': 'MenuItem',
      name: String(p.name || ''),
      ...(p.description ? { description: String(p.description) } : {}),
      ...(p.imageUrl ? { image: String(p.imageUrl) } : {}),
      offers: {
        '@type': 'Offer',
        priceCurrency: 'BRL',
        price: effectivePrice.toFixed(2),
        availability: isOpen ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder',
      },
    });
  });

  const sections = Array.from(grouped.entries()).map(([name, hasMenuItem]) => ({
    '@type': 'MenuSection',
    name,
    hasMenuItem,
  }));

  const categories = Array.from(grouped.keys()).filter((c) => c !== 'Cardápio').slice(0, 6);
  const hasAddress = Boolean(address?.street || address?.city);

  return {
    '@context': 'https://schema.org',
    '@type': 'FoodEstablishment',
    name: storeName,
    description,
    url: canonicalUrl,
    ...(ogImage ? { image: ogImage } : {}),
    ...(logoUrl ? { logo: logoUrl } : {}),
    ...(whatsapp ? { telephone: String(whatsapp) } : {}),
    ...(categories.length > 0 ? { servesCuisine: categories } : {}),
    acceptsReservations: false,
    ...(hasAddress
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: [address.street, address.number].filter(Boolean).join(', '),
            addressLocality: address.city || '',
            addressRegion: address.state || '',
            postalCode: address.zipCode || '',
            addressCountry: 'BR',
          },
        }
      : {}),
    ...(openingHoursSpecification.length > 0 ? { openingHoursSpecification } : {}),
    hasMenu: {
      '@type': 'Menu',
      name: `Cardápio ${storeName}`,
      hasMenuSection: sections,
    },
    potentialAction: {
      '@type': 'OrderAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${canonicalUrl}?utm_source=search_action`,
        actionPlatform: [
          'http://schema.org/DesktopWebPlatform',
          'http://schema.org/MobileWebPlatform',
        ],
      },
    },
  };
}

function phoneDigits(val) {
  return String(val || '').replace(/\D/g, '');
}

function normalizeNationalPhone(val) {
  let d = phoneDigits(val);
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) {
    d = d.slice(2);
  }
  return d;
}

function isCompleteTablePhone(val) {
  const d = normalizeNationalPhone(val);
  return d.length === 10 || d.length === 11;
}

function phonesMatch(a, b) {
  const na = normalizeNationalPhone(a);
  const nb = normalizeNationalPhone(b);
  if (na.length !== 10 && na.length !== 11) return false;
  if (nb.length !== 10 && nb.length !== 11) return false;
  return na === nb;
}

function hashClaimToken(token) {
  return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

function isUnclaimedOpenSession(session) {
  return (
    String(session?.status || '') === 'open' &&
    !isCompleteTablePhone(session?.customerPhone) &&
    !String(session?.claimTokenHash || '')
  );
}

function matchPublicTableSession(sessions, input) {
  const open = (sessions || []).filter((s) => String(s.status || '') === 'open');
  const claimTokenHash = String(input?.claimTokenHash || '');
  if (claimTokenHash) {
    const byToken = open.find((s) => s.claimTokenHash && s.claimTokenHash === claimTokenHash);
    if (byToken) return byToken;
  }
  if (isCompleteTablePhone(input?.customerPhone)) {
    return open.find((s) => phonesMatch(s.customerPhone, input.customerPhone)) || null;
  }
  return null;
}

function listClaimableSessions(sessions) {
  return (sessions || []).filter(isUnclaimedOpenSession).map((s) => ({
    id: String(s.id || ''),
    customerName: String(s.customerName || ''),
    orderCount: Array.isArray(s.orderIds) ? s.orderIds.length : Number(s.orderCount || 0),
  }));
}

function evaluateClaimAttempt({ session, tableId, customerName, customerPhone, openSessions }) {
  if (!String(customerName || '').trim() || !isCompleteTablePhone(customerPhone)) {
    return { ok: false, code: 'invalid-argument' };
  }
  if (!session || String(session.status || '') !== 'open' || String(session.tableId || '') !== String(tableId || '')) {
    return { ok: false, code: 'not-found' };
  }
  if (!isUnclaimedOpenSession(session)) {
    return { ok: false, code: 'already-exists' };
  }
  const ownsOther = (openSessions || []).some(
    (s) => s.id !== session.id && String(s.status || '') === 'open' && phonesMatch(s.customerPhone, customerPhone)
  );
  if (ownsOther) return { ok: false, code: 'phone-owns-other' };
  return { ok: true };
}

function matchTableSessionForQrOrder(openSessions, customerPhone) {
  if (!isCompleteTablePhone(customerPhone)) return null;
  return (
    (openSessions || []).find(
      (s) => String(s.status || '') === 'open' && phonesMatch(s.customerPhone, customerPhone)
    ) || null
  );
}

function publicTableChargeTotals(subtotal) {
  const safeSubtotal = roundMoney(subtotal);
  const serviceFeeAmount = roundMoney(safeSubtotal * 0.1);
  return {
    subtotal: safeSubtotal,
    serviceFeeAmount,
    total: roundMoney(safeSubtotal + serviceFeeAmount),
  };
}

function evaluateTableFulfillmentTransition(order, nextStatus) {
  const deliveryType = String(order?.deliveryType || '');
  const current = String(order?.fulfillmentStatus || '');
  const next = String(nextStatus || '');
  if (deliveryType !== 'table') {
    return { ok: true, action: 'update' };
  }
  if (next === 'out_for_delivery') {
    return { ok: false, code: 'failed-precondition' };
  }
  if (next === 'delivered') {
    if (current === 'delivered') return { ok: true, action: 'idempotent' };
    if (
      current === 'accepted' ||
      current === 'preparing' ||
      current === 'ready' ||
      current === 'out_for_delivery'
    ) {
      return { ok: true, action: 'update' };
    }
    return { ok: false, code: 'failed-precondition' };
  }
  return { ok: true, action: 'update' };
}

module.exports = {
  SCHEMA_DAYS,
  roundMoney,
  phoneDigits,
  normalizeNationalPhone,
  isCompleteTablePhone,
  phonesMatch,
  hashClaimToken,
  isUnclaimedOpenSession,
  matchPublicTableSession,
  listClaimableSessions,
  evaluateClaimAttempt,
  matchTableSessionForQrOrder,
  evaluateTableFulfillmentTransition,
  publicTableChargeTotals,
  computeEffectiveProductPrice,
  normalizeSearchText,
  sanitizeAiDiscoveryFlags,
  resolveDeliveryFeeFrom,
  buildPublicStoreIndexSummary,
  buildStoreMenuJsonLd,
};
