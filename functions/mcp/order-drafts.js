const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');

const onlineOrders = require('../online-orders');
const { normalizeBrPhoneDigits } = require('./mcp-auth-otp');
const { roundMoney, sanitizeAiDiscoveryFlags } = require('../online-orders-domain');

// ----------------------------------------------------------------------
// Order drafts built by AI agents (server-only collection: onlineOrderDrafts)
// Status flow: pending -> confirming -> confirmed (or back to pending on failure)
// ----------------------------------------------------------------------

const DRAFT_TTL_MS = 2 * 60 * 60 * 1000;
// Must exceed the function timeout, so a live attempt never loses its lock.
const CONFIRM_LOCK_MS = 2 * 60 * 1000;
const MAX_ITEMS = 50;
const MAX_QTY = 999;

const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const PAYMENT_METHODS = ['cash', 'pix', 'debit_card', 'credit_card'];
const REQUIRED_ADDRESS_FIELDS = ['street', 'number', 'neighborhood', 'city'];
const ADDRESS_TEXT_FIELDS = [
  'cep',
  'street',
  'number',
  'complement',
  'neighborhood',
  'city',
  'state',
  'reference',
];

const ERROR_MESSAGES = {
  store_not_found: 'Loja não encontrada.',
  store_closed: 'A loja está fechada no momento. Tente novamente quando ela abrir.',
  ai_discovery_disabled: 'Esta loja não aceita rascunhos de pedido via assistentes de IA.',
  mcp_ordering_disabled:
    'Esta loja não aceita confirmação direta via assistente. Envie o link de checkout ao cliente.',
  delivery_disabled: 'Esta loja não está aceitando entregas.',
  pickup_disabled: 'Esta loja não está aceitando retiradas.',
  out_of_delivery_area: 'O endereço está fora da área de entrega da loja.',
  below_min_order: 'O pedido não atinge o valor mínimo da loja.',
  product_unavailable: 'Um dos produtos não está mais disponível. Monte um novo rascunho.',
  price_changed: 'O preço do pedido mudou. Monte um novo rascunho e confirme o total com o cliente.',
  invalid_order: 'Pedido inválido.',
  invalid_payment_method: 'Forma de pagamento não aceita por esta loja.',
  order_not_found: 'Nenhum pedido anterior encontrado para este telefone nesta loja.',
  session_invalid_or_expired: 'Sessão inválida ou expirada. Solicite um novo código ao cliente.',
  draft_not_found: 'Rascunho não encontrado.',
  draft_expired: 'Rascunho expirado. Monte um novo pedido.',
  draft_confirming: 'Este pedido já está sendo confirmado. Aguarde alguns segundos e consulte de novo.',
  draft_already_confirmed: 'Este rascunho já foi confirmado. Nenhum pedido novo foi criado.',
};

class DraftError extends Error {
  constructor(errorCode, message, details = {}) {
    super(message || ERROR_MESSAGES[errorCode]);
    this.errorCode = errorCode;
    this.details = details;
  }
}

/** Translates errors thrown by online-orders.js; anything unexpected is returned unchanged. */
function toDraftError(err) {
  if (err instanceof DraftError || !(err instanceof HttpsError)) return err;
  if (err.code === 'not-found') return new DraftError('store_not_found');
  if (err.code === 'invalid-argument') return new DraftError('invalid_order', err.message);
  if (err.code !== 'failed-precondition') return err;
  if (['store_closed', 'plan', 'disabled'].includes(err.message)) {
    return new DraftError('store_closed');
  }
  if (err.message === 'product_missing') return new DraftError('product_unavailable');
  return new DraftError(ERROR_MESSAGES[err.message] ? err.message : 'invalid_order');
}

/** Business failures become `{ ok: false, errorCode, message }`; unexpected errors propagate. */
async function withStructuredErrors(run) {
  try {
    return await run();
  } catch (rawErr) {
    const err = toDraftError(rawErr);
    if (!(err instanceof DraftError)) throw err;
    return { ok: false, errorCode: err.errorCode, message: err.message, ...err.details };
  }
}

// ----------------------------------------------------------------------

function cleanText(value, maxLength) {
  return String(value ?? '')
    .trim()
    .slice(0, maxLength);
}

function omitEmpty(obj) {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
}

function formatBrl(value) {
  return `R$ ${roundMoney(value).toFixed(2).replace('.', ',')}`;
}

function storeUrl(baseUrl, slug) {
  return `${String(baseUrl || '').replace(/\/+$/, '')}/p/${slug}`;
}

function sanitizeAddressFields(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  ADDRESS_TEXT_FIELDS.forEach((field) => {
    const value = cleanText(raw[field], 160);
    if (value) out[field] = value;
  });
  if (Number.isFinite(raw.lat) && Number.isFinite(raw.lng)) {
    out.lat = raw.lat;
    out.lng = raw.lng;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function formatAddress(fields) {
  if (!fields) return '';
  const street = [fields.street, fields.number, fields.complement].filter(Boolean).join(', ');
  const city = [fields.city, fields.state].filter(Boolean).join('/');
  const reference = fields.reference ? `Ref.: ${fields.reference}` : '';
  return [street, fields.neighborhood, city, reference].filter(Boolean).join(' - ');
}

// ----------------------------------------------------------------------
// Live catalog revalidation
// ----------------------------------------------------------------------

function resolveComplements(line, groups, label) {
  const issues = [];
  const requested = new Map();
  (Array.isArray(line.complements) ? line.complements : []).forEach((complement) => {
    const qty = Math.floor(Number(complement?.qty ?? 1));
    if (!complement || !(qty > 0)) return;
    const group = groups.find((g) => g.id === complement.groupId);
    const option = group?.options.find((o) => o.id === complement.optionId);
    if (!option) {
      const name = complement.optionName || complement.optionId || 'complemento';
      issues.push({
        code: 'invalid_complements',
        message: `Complemento "${name}" de "${label}" não está mais disponível.`,
      });
      return;
    }
    const key = JSON.stringify([group.id, option.id]);
    requested.set(key, (requested.get(key) || 0) + qty);
  });

  // Same selection rules enforced by placeOnlineOrderInternal.
  const complements = [];
  let valid = true;
  groups.forEach((group) => {
    let selected = 0;
    let repeated = false;
    group.options.forEach((option) => {
      const qty = requested.get(JSON.stringify([group.id, option.id])) || 0;
      if (qty === 0) return;
      selected += qty;
      repeated = repeated || qty > 1;
      complements.push({
        groupId: group.id,
        groupName: group.name,
        optionId: option.id,
        optionName: option.name,
        qty,
        unitPrice: Math.max(
          0,
          roundMoney(group.pricingMode === 'same_price' ? group.uniformPrice : option.price)
        ),
      });
    });
    const min = Math.max(group.required ? 1 : 0, Number(group.minSelections || 0));
    const max = group.allowMultiple ? Math.max(1, Number(group.maxSelections || 1)) : 1;
    if (selected < min || selected > max || (repeated && !group.allowRepeat)) {
      valid = false;
      const rule = min === max ? `${min}` : `de ${min} a ${max}`;
      issues.push({
        code: 'invalid_complements',
        message: `"${label}" não foi incluído: escolha ${rule} opção(ões) em "${group.name}"${
          group.allowRepeat ? '' : ', sem repetir'
        }.`,
      });
    }
  });

  return { valid, complements, issues };
}

function resolveLine(line, catalogProducts, complementGroups) {
  const product = catalogProducts.find((p) => p.id === line?.productId);
  const label = product?.name || line?.productName || line?.name || 'Item';
  if (!product || !(Number(product.originalPrice ?? product.salePrice) > 0)) {
    return {
      item: null,
      issues: [{ code: 'product_unavailable', message: `"${label}" não está disponível no cardápio.` }],
    };
  }
  const qty = Number(line.qty);
  if (!(qty > 0 && qty <= MAX_QTY)) {
    return {
      item: null,
      issues: [{ code: 'invalid_order', message: `Quantidade inválida para "${label}".` }],
    };
  }

  const groups = complementGroups.filter(
    (g) => Array.isArray(g.productIds) && g.productIds.includes(product.id)
  );
  const { valid, complements, issues } = resolveComplements(line, groups, label);
  if (!valid) return { item: null, issues };

  const unitPrice = roundMoney(
    complements.reduce((sum, c) => sum + c.unitPrice * c.qty, Number(product.salePrice || 0))
  );
  const previousPrice = line.unitPrice == null ? NaN : Number(line.unitPrice);
  if (Number.isFinite(previousPrice) && Math.abs(previousPrice - unitPrice) > 0.009) {
    issues.push({
      code: 'price_changed',
      message: `Preço de "${label}" alterado de ${formatBrl(previousPrice)} para ${formatBrl(unitPrice)}.`,
    });
  }

  const notes = cleanText(line.notes, 300);
  return {
    issues,
    item: {
      productId: product.id,
      name: product.name,
      qty,
      unitPrice,
      lineTotal: roundMoney(unitPrice * qty),
      ...(notes ? { notes } : {}),
      ...(complements.length > 0 ? { complements } : {}),
    },
  };
}

function resolveLines(lines, catalogProducts, complementGroups) {
  const resolved = (Array.isArray(lines) ? lines : []).map((line) =>
    resolveLine(line, catalogProducts || [], complementGroups || [])
  );
  return {
    items: resolved.map(({ item }) => item).filter(Boolean),
    issues: resolved.flatMap(({ issues }) => issues),
  };
}

function revalidateReorderItems({ lastOrderItems, catalogProducts, complementGroups }) {
  const { items, issues } = resolveLines(lastOrderItems, catalogProducts, complementGroups);
  return { items, warnings: issues.map(({ message }) => message) };
}

function sumItems(items) {
  return roundMoney(items.reduce((sum, item) => sum + item.lineTotal, 0));
}

// ----------------------------------------------------------------------
// Delivery and payment rules
// ----------------------------------------------------------------------

function assertDeliveryTypeAccepted(storefront, deliveryType) {
  if (deliveryType === 'delivery' && !storefront.acceptDelivery) {
    throw new DraftError('delivery_disabled');
  }
  if (deliveryType === 'pickup' && !storefront.acceptPickup) {
    throw new DraftError('pickup_disabled');
  }
}

/** `incomplete` means the address lacks the data needed to quote, not that it is unserved. */
function quoteDraftDelivery(storefront, deliveryType, addressFields) {
  if (deliveryType !== 'delivery') return { fee: 0, incomplete: false };
  const quote = onlineOrders.resolveDeliveryQuoteServer(
    storefront.deliveryArea,
    storefront.deliveryFee,
    addressFields
  );
  if (quote.deliverable) return { fee: quote.fee, incomplete: false };
  const incomplete =
    quote.reason === 'address_coords_missing' ||
    (storefront.deliveryArea?.mode === 'neighborhood' && !addressFields?.neighborhood);
  if (!incomplete) throw new DraftError('out_of_delivery_area');
  return { fee: quote.fee, incomplete: true };
}

function isPaymentAccepted(storefront, method) {
  if (!PAYMENT_METHODS.includes(method)) return false;
  if (method === 'pix' && storefront.acceptOnlinePix) return true;
  return storefront.paymentMethodsOnDelivery.includes(method);
}

function missingOrderFields(draft) {
  const missing = [];
  if (!draft.customerName) missing.push('customerName');
  if (draft.deliveryType === 'delivery') {
    REQUIRED_ADDRESS_FIELDS.forEach((field) => {
      if (!draft.customerAddressFields?.[field]) missing.push(field);
    });
  }
  return missing;
}

// ----------------------------------------------------------------------
// Draft creation
// ----------------------------------------------------------------------

async function loadStoreForDraft(slug, session) {
  const store = await onlineOrders.loadStorefrontForSlugInternal(slug);
  const flags = sanitizeAiDiscoveryFlags(store.onlineStore);
  if (!flags.aiDiscoveryEnabled) throw new DraftError('ai_discovery_disabled');
  if (session && session.enterpriseId !== store.enterpriseId) {
    throw new DraftError('session_invalid_or_expired');
  }
  return { ...store, flags };
}

async function saveDraft({ db, baseUrl, store, session, input, items, warnings, originOrderId }) {
  const { storefront, enterpriseId, slug, flags } = store;
  const { deliveryType } = input;
  assertDeliveryTypeAccepted(storefront, deliveryType);

  const allWarnings = [...warnings];
  const customerAddressFields =
    deliveryType === 'delivery' ? sanitizeAddressFields(input.customerAddressFields) : null;
  const quote = quoteDraftDelivery(storefront, deliveryType, customerAddressFields);
  if (quote.incomplete) {
    allWarnings.push(
      'Endereço incompleto para calcular o frete. A taxa final será definida no link de checkout.'
    );
  }

  let paymentMethod = cleanText(input.paymentMethod, 20);
  if (paymentMethod && !isPaymentAccepted(storefront, paymentMethod)) {
    allWarnings.push('A forma de pagamento informada não é aceita pela loja. Escolha outra.');
    paymentMethod = '';
  }

  const subtotal = sumItems(items);
  const belowMinimum = subtotal < storefront.minOrderAmount;
  if (belowMinimum) {
    allWarnings.push(
      `O pedido mínimo da loja é ${formatBrl(storefront.minOrderAmount)}. Adicione mais itens.`
    );
  }

  const nowMs = Date.now();
  const ref = db.collection('onlineOrderDrafts').doc();
  const draft = omitEmpty({
    draftId: ref.id,
    enterpriseId,
    slug,
    status: 'pending',
    source: 'mcp_agent',
    originOrderId,
    sessionPhoneDigits: session?.phoneDigits,
    deliveryType,
    paymentMethod,
    customerName: cleanText(input.customerName, 120),
    customerPhone: session?.phoneDigits || normalizeBrPhoneDigits(input.customerPhone).slice(0, 15),
    customerAddress:
      deliveryType === 'delivery'
        ? cleanText(input.customerAddress, 300) || formatAddress(customerAddressFields)
        : '',
    customerAddressFields,
    notes: cleanText(input.notes, 500),
    items,
    warnings: allWarnings,
    subtotal,
    deliveryFee: quote.fee,
    total: roundMoney(subtotal + quote.fee),
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: Timestamp.fromMillis(nowMs + DRAFT_TTL_MS),
  });
  await ref.set(draft);

  const missingFields = missingOrderFields(draft);
  return {
    ok: true,
    ...toPublicDraft(draft),
    storeName: storefront.storeName,
    isOpen: storefront.isOpen,
    missingFields,
    checkoutUrl: `${storeUrl(baseUrl, slug)}/checkout?draft=${ref.id}&utm_source=ai_agent&utm_medium=mcp`,
    canConfirmDirectly:
      Boolean(session) &&
      flags.mcpOrderingEnabled &&
      storefront.isOpen === true &&
      !quote.incomplete &&
      !belowMinimum &&
      missingFields.length === 0,
    expiresInSeconds: DRAFT_TTL_MS / 1000,
  };
}

async function createOrderDraft({ db, baseUrl, slug, input, session = null }) {
  return withStructuredErrors(async () => {
    const lines = Array.isArray(input?.items) ? input.items : [];
    if (lines.length === 0 || lines.length > MAX_ITEMS) {
      throw new DraftError('invalid_order', `Informe de 1 a ${MAX_ITEMS} itens.`);
    }
    if (input.deliveryType !== 'delivery' && input.deliveryType !== 'pickup') {
      throw new DraftError('invalid_order', 'deliveryType deve ser "delivery" ou "pickup".');
    }

    const store = await loadStoreForDraft(slug, session);
    // Prices always come from the catalog, so agent-supplied ones are not even compared.
    const { items, issues } = resolveLines(
      lines.map((line) => ({ ...line, unitPrice: undefined })),
      store.storefront.products,
      store.storefront.complementGroups
    );
    if (issues.length > 0) throw new DraftError(issues[0].code, issues[0].message);

    return saveDraft({ db, baseUrl, store, session, input, items, warnings: [] });
  });
}

/** Exact phone match: the looser `phonesMatch` ignores the area code and would leak orders. */
async function findCustomerOrder({ db, enterpriseId, phoneDigits, orderId }) {
  const orders = db.collection(`enterprises/${enterpriseId}/onlineOrders`);
  if (orderId) {
    if (!DOC_ID_PATTERN.test(orderId)) return null;
    const snap = await orders.doc(orderId).get();
    const data = snap.exists ? snap.data() : null;
    const orderPhone = normalizeBrPhoneDigits(data?.customerPhoneDigits || data?.customerPhone);
    return data && orderPhone === phoneDigits ? { id: snap.id, ...data } : null;
  }
  const snap = await orders
    .where('customerPhoneDigits', 'in', [phoneDigits, `55${phoneDigits}`])
    .get();
  const discarded = ['rejected', 'cancelled'];
  return (
    snap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }))
      .filter((o) => !discarded.includes(o.status) && !discarded.includes(o.fulfillmentStatus))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null
  );
}

async function prepareReorderDraft({ db, baseUrl, slug, session, orderId }) {
  return withStructuredErrors(async () => {
    if (!session?.phoneDigits) throw new DraftError('session_invalid_or_expired');
    const store = await loadStoreForDraft(slug, session);
    const order = await findCustomerOrder({
      db,
      enterpriseId: store.enterpriseId,
      phoneDigits: session.phoneDigits,
      orderId,
    });
    if (!order) throw new DraftError('order_not_found');

    const { items, warnings } = revalidateReorderItems({
      lastOrderItems: order.items,
      catalogProducts: store.storefront.products,
      complementGroups: store.storefront.complementGroups,
    });
    if (items.length === 0) {
      throw new DraftError('product_unavailable', 'Nenhum item do pedido anterior está disponível.', {
        warnings,
      });
    }
    if (order.deliveryType === 'table') {
      warnings.push('O pedido anterior foi feito na mesa. Este rascunho é para retirada no balcão.');
    }

    return saveDraft({
      db,
      baseUrl,
      store,
      session,
      items,
      warnings,
      originOrderId: order.id,
      input: {
        deliveryType: order.deliveryType === 'delivery' ? 'delivery' : 'pickup',
        paymentMethod: order.paymentMethod,
        customerName: String(order.customerName || '').replace(/^mesa\s+\S+\s*[·•-]\s*/i, ''),
        customerAddress: order.customerAddress,
        customerAddressFields: order.customerAddressFields,
        notes: order.notes,
      },
    });
  });
}

// ----------------------------------------------------------------------
// Confirmation
// ----------------------------------------------------------------------

function assertDraftConfirmable(draft, session, nowMs = Date.now()) {
  const fail = (errorCode, details) => ({ ok: false, errorCode, ...details });
  if (!session?.enterpriseId || !session.phoneDigits) return fail('session_invalid_or_expired');
  if (!draft || draft.enterpriseId !== session.enterpriseId) return fail('draft_not_found');
  if (draft.sessionPhoneDigits && draft.sessionPhoneDigits !== session.phoneDigits) {
    return fail('session_invalid_or_expired');
  }
  if (draft.status === 'confirmed') {
    return fail('draft_already_confirmed', {
      confirmedOrderId: draft.confirmedOrderId,
      confirmedOrderCode: draft.confirmedOrderCode,
    });
  }
  if (
    draft.status === 'confirming' &&
    nowMs - Number(draft.confirmingAtMs || 0) < CONFIRM_LOCK_MS
  ) {
    return fail('draft_confirming');
  }
  if (Number(draft.expiresAtMs || 0) <= nowMs) return fail('draft_expired');
  if (draft.status !== 'pending' && draft.status !== 'confirming') return fail('draft_expired');
  return { ok: true };
}

function withExpiryMs(draft) {
  return { ...draft, expiresAtMs: draft.expiresAt?.toMillis?.() || 0 };
}

function orderRefOf(db, enterpriseId, orderId) {
  return db.doc(`enterprises/${enterpriseId}/onlineOrders/${orderId}`);
}

function confirmedPatch(orderId, order, session) {
  return {
    status: 'confirmed',
    confirmedOrderId: orderId,
    confirmedOrderCode: String(order.code || ''),
    sessionPhoneDigits: session.phoneDigits,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Atomically locks the draft for one attempt. The order id is reserved in the draft and
 * reused by every retry, so an interrupted attempt can never lead to a second order.
 */
async function claimDraft({ db, draftRef, session, attemptId }) {
  const newOrderId = db.collection(`enterprises/${session.enterpriseId}/onlineOrders`).doc().id;
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(draftRef);
    const draft = snap.exists ? withExpiryMs(snap.data()) : null;
    const nowMs = Date.now();
    const verdict = assertDraftConfirmable(draft, session, nowMs);

    const mayRecover = verdict.ok || ['draft_confirming', 'draft_expired'].includes(verdict.errorCode);
    if (mayRecover && draft.reservedOrderId) {
      const orderSnap = await tx.get(orderRefOf(db, draft.enterpriseId, draft.reservedOrderId));
      if (orderSnap.exists) {
        const patch = confirmedPatch(orderSnap.id, orderSnap.data(), session);
        tx.update(draftRef, patch);
        return { verdict: assertDraftConfirmable({ ...draft, ...patch }, session, nowMs), draft };
      }
    }
    if (!verdict.ok) return { verdict, draft };

    const orderId = draft.reservedOrderId || newOrderId;
    tx.update(draftRef, {
      status: 'confirming',
      confirmingAtMs: nowMs,
      confirmAttemptId: attemptId,
      reservedOrderId: orderId,
    });
    return { verdict, draft, orderId };
  });
}

/** Ends an attempt from what is actually stored: confirmed if the order exists, else pending. */
async function settleDraft({ db, draftRef, draft, orderId, session, attemptId }) {
  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRefOf(db, draft.enterpriseId, orderId));
    const current = (await tx.get(draftRef)).data() || {};
    const ownsLock = current.status === 'confirming' && current.confirmAttemptId === attemptId;
    if (orderSnap.exists) {
      if (current.status !== 'confirmed') {
        tx.update(draftRef, confirmedPatch(orderId, orderSnap.data(), session));
      }
      return orderSnap.data();
    }
    if (ownsLock) tx.update(draftRef, { status: 'pending' });
    return null;
  });
}

/** The customer agreed to the draft total, so any difference from the live store aborts. */
async function placeDraftOrder({ baseUrl, draft, session, orderId, paymentMethod, notes }) {
  const { storefront, onlineStore, enterpriseId } =
    await onlineOrders.loadStorefrontForSlugInternal(draft.slug);
  if (enterpriseId !== draft.enterpriseId) throw new DraftError('store_not_found');
  if (!sanitizeAiDiscoveryFlags(onlineStore).mcpOrderingEnabled) {
    throw new DraftError('mcp_ordering_disabled');
  }
  if (storefront.isOpen !== true) throw new DraftError('store_closed');

  const missingFields = missingOrderFields(draft);
  if (!paymentMethod) missingFields.push('paymentMethod');
  if (missingFields.length > 0) {
    throw new DraftError(
      'missing_order_data',
      `Faltam dados para confirmar o pedido: ${missingFields.join(', ')}.`,
      { missingFields }
    );
  }
  if (!isPaymentAccepted(storefront, paymentMethod)) {
    throw new DraftError('invalid_payment_method');
  }

  const { issues } = resolveLines(draft.items, storefront.products, storefront.complementGroups);
  if (issues.length > 0) throw new DraftError(issues[0].code, issues[0].message);
  if (draft.subtotal < storefront.minOrderAmount) throw new DraftError('below_min_order');

  assertDeliveryTypeAccepted(storefront, draft.deliveryType);
  const quote = quoteDraftDelivery(storefront, draft.deliveryType, draft.customerAddressFields);
  if (quote.incomplete) throw new DraftError('out_of_delivery_area');
  if (Math.abs(quote.fee - draft.deliveryFee) > 0.009) throw new DraftError('price_changed');

  await onlineOrders.placeOnlineOrderInternal(
    {
      slug: draft.slug,
      deliveryType: draft.deliveryType,
      paymentMethod,
      customerName: draft.customerName,
      customerPhone: session.phoneDigits,
      customerAddress: draft.customerAddress,
      customerAddressFields: draft.customerAddressFields,
      notes: cleanText(notes, 500) || draft.notes,
      items: draft.items,
      origin: baseUrl,
      utm: { source: 'ai_agent', medium: 'mcp' },
    },
    { orderSource: 'mcp_agent', orderId }
  );
  return storefront;
}

async function confirmOrderFromDraft({ db, baseUrl, draftId, session, paymentMethod, notes }) {
  return withStructuredErrors(async () => {
    if (!session?.enterpriseId || !session.phoneDigits) {
      throw new DraftError('session_invalid_or_expired');
    }
    if (!DOC_ID_PATTERN.test(String(draftId || ''))) throw new DraftError('draft_not_found');

    const attemptId = crypto.randomUUID();
    const draftRef = db.doc(`onlineOrderDrafts/${draftId}`);
    const { verdict, draft, orderId } = await claimDraft({ db, draftRef, session, attemptId });
    const statusUrlOf = (id) => `${storeUrl(baseUrl, draft.slug)}/order/${id}`;
    if (!verdict.ok) {
      const { ok, errorCode, ...details } = verdict;
      throw new DraftError(errorCode, undefined, {
        ...details,
        ...(details.confirmedOrderId ? { statusUrl: statusUrlOf(details.confirmedOrderId) } : {}),
      });
    }

    const chosenPayment = paymentMethod || draft.paymentMethod;
    let storefront = null;
    let placeError = null;
    try {
      storefront = await placeDraftOrder({
        baseUrl,
        draft,
        session,
        orderId,
        paymentMethod: chosenPayment,
        notes,
      });
    } catch (err) {
      placeError = err;
    }

    let order = null;
    try {
      order = await settleDraft({ db, draftRef, draft, orderId, session, attemptId });
    } catch (settleErr) {
      // The lock expires by itself and the next attempt recovers from the reserved order id.
      console.error('confirmOrderFromDraft settle error:', settleErr?.message || settleErr);
      throw placeError || settleErr;
    }
    if (!order) throw placeError || new Error('order missing after confirmation');
    if (placeError) {
      console.warn('confirmOrderFromDraft post-order error:', placeError.message);
    }

    return {
      ok: true,
      orderId,
      code: order.code,
      total: order.total,
      paymentMethod: chosenPayment,
      statusUrl: statusUrlOf(orderId),
      ...(chosenPayment === 'pix' && storefront?.pixKey ? { pixKey: storefront.pixKey } : {}),
    };
  });
}

// ----------------------------------------------------------------------
// erpActions: checkout hydration (?draft=<draftId>)
// ----------------------------------------------------------------------

function toPublicDraft(draft) {
  return {
    draftId: draft.draftId,
    slug: draft.slug,
    deliveryType: draft.deliveryType,
    paymentMethod: draft.paymentMethod || null,
    customerName: draft.customerName || null,
    customerPhone: draft.customerPhone || null,
    customerAddress: draft.customerAddress || null,
    customerAddressFields: draft.customerAddressFields || null,
    notes: draft.notes || null,
    items: draft.items,
    warnings: draft.warnings || [],
    subtotal: draft.subtotal,
    deliveryFee: draft.deliveryFee,
    total: draft.total,
  };
}

async function getOnlineOrderDraft(request) {
  const draftId = String(request.data?.draftId || '').trim();
  if (!DOC_ID_PATTERN.test(draftId)) {
    throw new HttpsError('invalid-argument', 'draftId inválido');
  }
  const slug = onlineOrders.normalizeStoreSlug(request.data?.slug);
  const snap = await getFirestore().doc(`onlineOrderDrafts/${draftId}`).get();
  if (!snap.exists) return null;

  const draft = withExpiryMs(snap.data());
  if (draft.slug !== slug || draft.status !== 'pending' || draft.expiresAtMs <= Date.now()) {
    return null;
  }
  return toPublicDraft({ ...draft, draftId });
}

module.exports = {
  revalidateReorderItems,
  assertDraftConfirmable,
  createOrderDraft,
  prepareReorderDraft,
  confirmOrderFromDraft,
  handlers: { getOnlineOrderDraft },
};
