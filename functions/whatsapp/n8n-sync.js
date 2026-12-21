const { normalizeBrWhatsappNumber } = require('./evolution-client');
const { normalizeAutoReplyConfig, normalizeAiAssistantConfig } = require('./ai-assistant');

// ----------------------------------------------------------------------

const DEFAULT_SYNC_TIMEOUT_MS = 8000;

const ORDER_STATUS_LABELS = {
  pending: 'Aguardando confirmação',
  accepted: 'Aceito / Em preparo',
  preparing: 'Em preparo',
  ready: 'Pronto',
  out_for_delivery: 'Saiu para entrega',
  delivered: 'Entregue',
  completed: 'Concluído',
  rejected: 'Recusado',
  cancelled: 'Cancelado',
};

function phoneDigitsOnly(raw) {
  return String(raw || '').replace(/\D/g, '');
}

/**
 * Normalizes a Brazilian phone number into a canonical 10-digit key (DDD + last 8 digits),
 * bridging WhatsApp JIDs that omit the 9th digit (e.g. 554199601055 vs (41) 99960-1055).
 */
function normalizeBrPhoneKey(raw) {
  let digits = phoneDigitsOnly(raw);
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits[2] === '9') {
    return digits.slice(0, 2) + digits.slice(3);
  }
  if (digits.length === 10) {
    return digits;
  }
  return digits.slice(-10);
}

function brPhonesMatch(a, b) {
  const ka = normalizeBrPhoneKey(a);
  const kb = normalizeBrPhoneKey(b);
  if (ka.length < 10 || kb.length < 10) return false;
  return ka === kb;
}

function formatAddressFromParts(parts = {}) {
  const street = String(parts.street || parts.address || '').trim();
  const number = String(parts.number || parts.addressNumber || '').trim();
  const complement = String(parts.complement || '').trim();
  const neighborhood = String(parts.neighborhood || '').trim();
  const city = String(parts.city || '').trim();
  const state = String(parts.state || '').trim();
  const cep = String(parts.cep || parts.zipCode || '').trim();

  const line1 = [street, number].filter(Boolean).join(', ');
  const line2 = [complement, neighborhood].filter(Boolean).join(' - ');
  const line3 = [city, state].filter(Boolean).join('/');
  return [line1, line2, line3, cep ? `CEP ${cep}` : ''].filter(Boolean).join(' · ');
}

function mapOrderItems(items) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 15).map((item) => ({
    ...(item?.productId ? { productId: String(item.productId) } : {}),
    name: String(item?.productName || item?.name || 'Item').trim(),
    qty: Number(item?.qty || item?.quantity || 1),
    unitPrice: Number(item?.unitPrice || item?.price || 0),
    ...(item?.notes ? { notes: String(item.notes).trim().slice(0, 80) } : {}),
  }));
}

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

function normalizeMatchText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function generateWhatsappOrderCode(now = new Date()) {
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, 'X');
  return `OL-${ymd}-${suffix}`;
}

function buildWhatsappOrderDocument({
  enterprise = {},
  products = [],
  input = {},
  code = generateWhatsappOrderCode(),
  timestamp = new Date().toISOString(),
}) {
  const onlineStore = enterprise.onlineStore || {};
  const rawDeliveryType = String(input.deliveryType || '').trim().toLowerCase();
  const deliveryType = rawDeliveryType === 'pickup' ? 'pickup' : 'delivery';

  if (deliveryType === 'delivery' && onlineStore.acceptDelivery === false) {
    return { ok: false, errorCode: 'delivery_disabled', message: 'A loja não está aceitando entregas no momento.' };
  }
  if (deliveryType === 'pickup' && onlineStore.acceptPickup === false) {
    return { ok: false, errorCode: 'pickup_disabled', message: 'A loja não está aceitando retirada no balcão no momento.' };
  }

  const rawPayment = String(input.paymentMethod || '').trim().toLowerCase();
  const paymentAlias = {
    dinheiro: 'cash',
    cash: 'cash',
    pix: 'pix',
    credito: 'credit_card',
    crédito: 'credit_card',
    cartao_credito: 'credit_card',
    credit_card: 'credit_card',
    debito: 'debit_card',
    débito: 'debit_card',
    cartao_debito: 'debit_card',
    debit_card: 'debit_card',
  };
  const paymentMethod = paymentAlias[rawPayment] || '';
  if (!['cash', 'pix', 'debit_card', 'credit_card'].includes(paymentMethod)) {
    return {
      ok: false,
      errorCode: 'invalid_payment',
      message: 'Forma de pagamento inválida. Escolha PIX, Dinheiro, Cartão de Crédito ou Débito.',
    };
  }

  const customerName = String(input.customerName || '').trim() || 'Cliente WhatsApp';
  const customerPhone = String(input.customerPhone || '').trim();
  const customerPhoneDigits = phoneDigitsOnly(customerPhone);
  if (customerPhoneDigits.length < 10) {
    return { ok: false, errorCode: 'invalid_phone', message: 'Telefone do cliente inválido.' };
  }

  const customerAddress = String(input.customerAddress || '').trim();
  if (deliveryType === 'delivery' && customerAddress.length < 5) {
    return {
      ok: false,
      errorCode: 'address_required',
      message: 'Informe o endereço completo para entrega.',
    };
  }

  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (rawItems.length === 0) {
    return { ok: false, errorCode: 'empty_items', message: 'Nenhum item válido informado no pedido.' };
  }

  const activeProducts = products.filter(
    (p) =>
      p &&
      p.active !== false &&
      p.availableOnline !== false &&
      p.type !== 'raw' &&
      Number(p.salePrice || 0) > 0
  );
  const byId = new Map(activeProducts.map((p) => [String(p.id || ''), p]));
  const byNormName = new Map(activeProducts.map((p) => [normalizeMatchText(p.name), p]));

  const validatedItems = [];
  for (const line of rawItems) {
    const qty = Math.floor(Number(line?.qty || line?.quantity || 0));
    if (!(qty > 0) || qty > 50) {
      return { ok: false, errorCode: 'invalid_qty', message: 'Quantidade inválida em um dos itens.' };
    }
    const reqId = String(line?.productId || '').trim();
    const reqName = String(line?.productName || line?.name || '').trim();
    let product = reqId ? byId.get(reqId) : null;
    if (!product && reqName) {
      const normReq = normalizeMatchText(reqName);
      product =
        byNormName.get(normReq) ||
        activeProducts.find((p) => {
          const normProd = normalizeMatchText(p.name);
          return normProd.includes(normReq) || normReq.includes(normProd);
        }) ||
        null;
    }
    if (!product) {
      return {
        ok: false,
        errorCode: 'product_unavailable',
        message: `Produto indisponível no cardápio: ${reqName || reqId || 'item'}.`,
      };
    }

    const { effectivePrice: unitPrice } = computeEffectiveProductPrice(product);
    if (!(unitPrice > 0)) {
      return {
        ok: false,
        errorCode: 'product_unavailable',
        message: `Produto sem preço ativo: ${product.name}.`,
      };
    }

    const itemObj = {
      productId: String(product.id),
      productName: String(product.name || ''),
      productSku: String(product.sku || ''),
      unit: String(product.unit || 'un'),
      qty,
      baseUnitPrice: unitPrice,
      unitPrice,
      lineTotal: roundMoney(unitPrice * qty),
    };
    const notes = line?.notes != null ? String(line.notes).trim().slice(0, 160) : '';
    if (notes) itemObj.notes = notes;
    validatedItems.push(itemObj);
  }

  const deliveryFee =
    deliveryType === 'delivery'
      ? Math.max(0, roundMoney(Number(onlineStore.defaultDeliveryFee ?? enterprise.defaultDeliveryFee ?? 0)))
      : 0;
  const subtotal = roundMoney(validatedItems.reduce((sum, it) => sum + it.lineTotal, 0));
  const total = roundMoney(subtotal + deliveryFee);

  const paymentChannel = paymentMethod === 'pix' ? 'online' : 'on_delivery';
  const paymentStatus = paymentChannel === 'online' ? 'awaiting_confirmation' : 'pay_on_delivery';

  const notes = input.notes != null ? String(input.notes).trim().slice(0, 300) : '';
  const docData = {
    code,
    status: 'pending',
    fulfillmentStatus: 'pending',
    customerName,
    customerPhone,
    customerPhoneDigits,
    ...(deliveryType === 'delivery' ? { customerAddress } : {}),
    deliveryType,
    deliveryFee,
    paymentMethod,
    paymentChannel,
    paymentStatus,
    orderSource: 'whatsapp',
    requestedByType: 'customer',
    items: validatedItems,
    subtotal,
    total,
    ...(notes ? { notes } : {}),
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  return {
    ok: true,
    docData,
    summary: {
      code,
      subtotal,
      deliveryFee,
      total,
      deliveryType,
      paymentMethod,
      customerAddress: deliveryType === 'delivery' ? customerAddress : '',
      items: validatedItems,
    },
  };
}

function buildCustomerContextPayload({ customer = null, orders = [], sales = [] } = {}) {
  const sortedOrders = Array.isArray(orders)
    ? [...orders].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    : [];
  const sortedSales = Array.isArray(sales)
    ? [...sales].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    : [];

  const latestOnline = sortedOrders[0] || null;
  const latestSale = sortedSales[0] || null;
  const latest = latestOnline || latestSale;

  if (!customer && !latest) {
    return {
      found: false,
      customer: null,
      lastOrder: null,
      recentOrdersCount: 0,
      source: 'none',
    };
  }

  const orderAddrFields = latestOnline?.customerAddressFields || {};
  const addressParts = {
    street: customer?.address || customer?.street || orderAddrFields.street || '',
    number: customer?.addressNumber || customer?.number || orderAddrFields.number || '',
    complement: customer?.complement || orderAddrFields.complement || '',
    neighborhood: customer?.neighborhood || orderAddrFields.neighborhood || '',
    city: customer?.city || orderAddrFields.city || '',
    state: customer?.state || orderAddrFields.state || '',
    cep: customer?.zipCode || customer?.cep || orderAddrFields.cep || '',
  };
  const formattedParts = formatAddressFromParts(addressParts);
  const fullAddress =
    formattedParts ||
    String(latestOnline?.customerAddress || latestSale?.customerAddress || '').trim();

  const customerPayload = {
    id: customer?.id ? String(customer.id) : null,
    name: String(
      customer?.name || latestOnline?.customerName || latestSale?.customerName || ''
    ).trim(),
    phone: String(
      customer?.phone ||
        customer?.whatsapp ||
        latestOnline?.customerPhone ||
        latestSale?.customerPhone ||
        ''
    ).trim(),
    fullAddress,
    ...addressParts,
  };

  let lastOrder = null;
  if (latest) {
    const rawStatus = String(latest.fulfillmentStatus || latest.status || 'completed');
    lastOrder = {
      id: String(latest.id || ''),
      code: String(latest.code || latest.id || ''),
      status: String(latest.status || 'completed'),
      fulfillmentStatus: rawStatus,
      statusLabel: ORDER_STATUS_LABELS[rawStatus] || ORDER_STATUS_LABELS[latest.status] || rawStatus,
      createdAt: String(latest.createdAt || ''),
      total: Number(latest.total || 0),
      deliveryType: String(latest.deliveryType || (latestOnline ? 'delivery' : 'pos')),
      paymentMethod: String(
        latest.paymentMethod ||
          (Array.isArray(latest.payments) && latest.payments[0]?.method) ||
          ''
      ),
      customerAddress: String(latest.customerAddress || fullAddress || '').trim(),
      items: mapOrderItems(latest.items),
    };
  }

  return {
    found: true,
    customer: customerPayload,
    lastOrder,
    recentOrdersCount: sortedOrders.length || sortedSales.length,
    source: customer ? 'customers' : latestOnline ? 'onlineOrders' : 'sales',
  };
}

function buildN8nTenantSnapshot({
  enterpriseId,
  enterprise = {},
  storeContext = {},
  nowIso = new Date().toISOString(),
}) {
  const wa = enterprise.whatsappIntegration || {};
  const onlineStore = enterprise.onlineStore || {};
  const instanceName = String(wa.instanceName || '').trim();
  const ownerAlertPhone = wa.ownerAlertPhone
    ? normalizeBrWhatsappNumber(wa.ownerAlertPhone)
    : '';

  return {
    enterpriseId: String(enterpriseId || ''),
    instanceName,
    enabled: wa.enabled !== false,
    storeName: String(
      storeContext.storeName || enterprise.tradeName || enterprise.name || 'Nossa Loja'
    ),
    storeSlug: String(storeContext.slug || onlineStore.slug || '').trim(),
    catalogUrl: String(storeContext.catalogUrl || '').trim(),
    ownerAlertPhone,
    openingHours: Array.isArray(onlineStore.openingHours) ? onlineStore.openingHours : [],
    estimatedMinutes: Number(storeContext.estimatedMinutes || onlineStore.estimatedMinutes || 35),
    acceptDelivery: storeContext.acceptDelivery !== false,
    acceptPickup: storeContext.acceptPickup !== false,
    defaultDeliveryFee: Number(storeContext.defaultDeliveryFee || 0),
    paymentMethods: Array.isArray(storeContext.paymentMethods)
      ? storeContext.paymentMethods
      : ['pix', 'cash', 'credit_card', 'debit_card'],
    autoReply: normalizeAutoReplyConfig(wa.autoReply),
    aiAssistant: normalizeAiAssistantConfig(wa.aiAssistant),
    products: Array.isArray(storeContext.products) ? storeContext.products.slice(0, 40) : [],
    syncedAt: nowIso,
  };
}

async function pushTenantSnapshotToN8n({
  syncUrl,
  syncSecret,
  snapshot,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_SYNC_TIMEOUT_MS,
}) {
  const cleanUrl = String(syncUrl || '').trim();
  if (!cleanUrl || !/^https?:\/\/.+/i.test(cleanUrl)) {
    return { synced: false, warning: null };
  }
  if (!snapshot || !snapshot.instanceName) {
    return { synced: false, warning: 'Instância WhatsApp ainda não definida para sincronização.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (syncSecret) {
      headers['x-erp-sync-secret'] = String(syncSecret);
    }

    const res = await fetchImpl(cleanUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(snapshot),
      signal: controller.signal,
    });

    if (!res.ok) {
      const bodyPreview = await res.text().catch(() => '');
      return {
        synced: false,
        warning: `n8n retornou HTTP ${res.status}${bodyPreview ? `: ${bodyPreview.slice(0, 120)}` : ''}`,
      };
    }

    return { synced: true, warning: null };
  } catch (err) {
    const msg =
      err?.name === 'AbortError'
        ? `Timeout (${timeoutMs}ms) ao sincronizar com n8n.`
        : String(err?.message || 'Erro de rede ao sincronizar com n8n.');
    return { synced: false, warning: msg };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  brPhonesMatch,
  normalizeBrPhoneKey,
  buildN8nTenantSnapshot,
  pushTenantSnapshotToN8n,
  buildCustomerContextPayload,
  generateWhatsappOrderCode,
  buildWhatsappOrderDocument,
  computeEffectiveProductPrice,
};
