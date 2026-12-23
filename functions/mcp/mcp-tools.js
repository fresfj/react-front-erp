const mcpAuth = require('./mcp-auth-otp');
const orderDrafts = require('./order-drafts');
const onlineOrders = require('../online-orders');
const whatsappService = require('../whatsapp/whatsapp-service');
const discovery = require('../ai-discovery/discovery-service');
const { normalizeSearchText } = require('../online-orders-domain');
const { renderStoreLlmsTxt, renderPlatformLlmsTxt } = require('../ai-discovery/discovery-domain');

// ----------------------------------------------------------------------
// MCP tools and resources. Business failures are returned as
// `{ errorCode, message, suggestedAction }`; unexpected errors propagate.
// ----------------------------------------------------------------------

const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const DISCARDED_STATUSES = ['rejected', 'cancelled'];
const SEARCH_STOP_WORDS = new Set(['a', 'o', 'e', 'em', 'de', 'do', 'da', 'no', 'na', 'para']);
const CONFIRM_RETRY_SECONDS = 10;

const INSTRUCTIONS =
  'Encontre a loja com search_stores e leia o cardápio com get_store_menu. Para um pedido novo, use create_order_draft e entregue o checkoutUrl ao cliente. Para repetir pedidos ou confirmar no chat, autentique com request_customer_otp e verify_customer_otp. Antes de confirm_order_from_draft, mostre itens e total e obtenha a aprovação explícita do cliente. Nunca invente preços ou produtos.';

const NEW_SESSION_ACTION =
  'Chame request_customer_otp e verify_customer_otp para esta mesma loja e repita com o novo sessionToken.';
const NEW_OTP_ACTION = 'Chame request_customer_otp para enviar um novo código ao cliente.';
const NEW_DRAFT_ACTION =
  'Monte um novo rascunho com create_order_draft ou prepare_reorder_draft e confirme o total com o cliente.';
const REVIEW_MENU_ACTION =
  'Consulte get_store_menu e ajuste produtos, quantidades e complementos com o cliente.';
const CHECKOUT_LINK_ACTION =
  'Use create_order_draft e envie o checkoutUrl para o cliente finalizar no site.';

const ERROR_GUIDANCE = {
  store_not_found: 'Use search_stores para encontrar o slug correto da loja.',
  store_closed: 'Informe os horários da loja ao cliente e tente novamente quando ela abrir.',
  ai_discovery_disabled: 'Oriente o cliente a contatar a loja diretamente ou busque outra loja.',
  mcp_ordering_disabled: 'Envie o checkoutUrl do rascunho para o cliente finalizar no site.',
  delivery_disabled: 'Ofereça a retirada no balcão (deliveryType "pickup").',
  pickup_disabled: 'Ofereça a entrega (deliveryType "delivery").',
  out_of_delivery_area: 'Confira o endereço com o cliente, ofereça retirada ou busque outra loja.',
  below_min_order: 'Sugira mais itens do cardápio e monte um novo rascunho.',
  product_unavailable: REVIEW_MENU_ACTION,
  invalid_complements: REVIEW_MENU_ACTION,
  invalid_order: REVIEW_MENU_ACTION,
  price_changed: NEW_DRAFT_ACTION,
  invalid_payment_method: 'Consulte paymentMethods em get_store_menu e peça ao cliente que escolha.',
  missing_order_data:
    'Peça ao cliente os dados de missingFields. paymentMethod vai em confirm_order_from_draft; os demais exigem um novo create_order_draft.',
  invalid_phone: 'Peça ao cliente o celular com DDD e tente novamente.',
  whatsapp_not_configured: CHECKOUT_LINK_ACTION,
  otp_rate_limited: `Aguarde 15 minutos. Alternativa: ${CHECKOUT_LINK_ACTION}`,
  otp_invalid: 'Peça ao cliente que confira o código e chame verify_customer_otp novamente.',
  otp_expired: NEW_OTP_ACTION,
  otp_max_attempts: NEW_OTP_ACTION,
  session_invalid_or_expired: NEW_SESSION_ACTION,
  missing_customer_identity: `Informe o customerPhone usado no pedido. Alternativa: ${NEW_SESSION_ACTION}`,
  order_not_found:
    'Confira com o cliente a loja, o pedido e o telefone. Para um pedido novo, use create_order_draft.',
  draft_not_found: NEW_DRAFT_ACTION,
  draft_expired: NEW_DRAFT_ACTION,
  draft_confirming: `Aguarde ${CONFIRM_RETRY_SECONDS} segundos e chame confirm_order_from_draft de novo com o mesmo draftId, por até 2 minutos. Não crie outro rascunho.`,
  draft_already_confirmed:
    'Não confirme de novo. Informe ao cliente o pedido existente e acompanhe com get_order_status.',
};

function toolError(errorCode, message, details = {}) {
  return {
    ...details,
    errorCode,
    message,
    suggestedAction:
      ERROR_GUIDANCE[errorCode] || 'Explique o problema ao cliente e revise os dados informados.',
  };
}

/** Converts the `{ ok, ... }` results of the domain modules to the tool contract. */
function toToolResult(result) {
  const { ok, errorCode, message, ...details } = result;
  if (ok) return details;
  return toolError(errorCode, message, {
    ...details,
    ...(errorCode === 'draft_confirming' ? { retryAfterSeconds: CONFIRM_RETRY_SECONDS } : {}),
  });
}

class ToolFailure extends Error {
  constructor(errorCode, message) {
    super(message);
    this.errorCode = errorCode;
  }
}

function withToolErrors(handler) {
  return async (args) => {
    try {
      return await handler(args);
    } catch (err) {
      if (!(err instanceof ToolFailure)) throw err;
      return toolError(err.errorCode, err.message);
    }
  };
}

const storeNotFound = () => new ToolFailure('store_not_found', 'Loja não encontrada.');

// ----------------------------------------------------------------------
// JSON Schemas
// ----------------------------------------------------------------------

const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const num = (description, extra = {}) => ({ type: 'number', description, ...extra });
const int = (description, minimum, maximum) => ({ type: 'integer', description, minimum, maximum });
const obj = (properties, required = [], extra = {}) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
  ...extra,
});

const SLUG = str('Identificador da loja retornado por search_stores. Ex.: "super-acai".');
const SESSION_TOKEN = str(
  'Token retornado por verify_customer_otp. Vale 30 minutos e somente para a loja em que foi gerado.'
);
const DELIVERY_TYPE = str('"delivery" para entrega ou "pickup" para retirada no balcão.', {
  enum: ['delivery', 'pickup'],
});
const PAYMENT_METHOD = str(
  'Forma de pagamento escolhida pelo cliente: "cash" (dinheiro), "pix", "debit_card" ou "credit_card". Deve estar em paymentMethods de get_store_menu.',
  { enum: ['cash', 'pix', 'debit_card', 'credit_card'] }
);

const ORDER_ITEM = obj(
  {
    productId: str('productId retornado por get_store_menu.'),
    qty: num('Quantidade do produto.', { minimum: 0.001, maximum: 999 }),
    notes: str('Observação do item. Ex.: "sem cebola".'),
    complements: {
      type: 'array',
      description: 'Complementos escolhidos, respeitando minSelections e maxSelections do grupo.',
      maxItems: 50,
      items: obj(
        {
          groupId: str('groupId do grupo de complementos.'),
          optionId: str('optionId da opção escolhida.'),
          qty: int('Quantidade da opção. Padrão: 1.', 1, 99),
        },
        ['groupId', 'optionId']
      ),
    },
  },
  ['productId', 'qty']
);

const ADDRESS_FIELDS = obj(
  {
    cep: str('CEP.'),
    street: str('Rua ou avenida.'),
    number: str('Número.'),
    complement: str('Complemento.'),
    neighborhood: str('Bairro.'),
    city: str('Cidade.'),
    state: str('UF com 2 letras.'),
    reference: str('Ponto de referência.'),
    lat: num('Latitude. Necessária em lojas com entrega por raio.', { minimum: -90, maximum: 90 }),
    lng: num('Longitude. Necessária em lojas com entrega por raio.', {
      minimum: -180,
      maximum: 180,
    }),
  },
  [],
  { description: 'Endereço de entrega. Obrigatório para confirmar pedidos com entrega.' }
);

// ----------------------------------------------------------------------
// Mappers
// ----------------------------------------------------------------------

function toStoreSummary(baseUrl, store) {
  return {
    slug: store.slug,
    storeName: store.storeName,
    description: store.description,
    neighborhood: store.neighborhood,
    city: store.city,
    state: store.state,
    categories: store.categories || [],
    topProducts: store.topProducts || [],
    acceptDelivery: store.acceptDelivery !== false,
    acceptPickup: store.acceptPickup !== false,
    minOrderAmount: store.minOrderAmount,
    deliveryFeeFrom: store.deliveryFeeFrom,
    storeUrl: `${baseUrl}/p/${store.slug}`,
    llmsUrl: `${baseUrl}/p/${store.slug}/llms.txt`,
  };
}

function toMenuProduct(product) {
  return {
    productId: product.id,
    name: product.name,
    category: product.category,
    description: product.description,
    price: product.salePrice,
    ...(product.salePrice < product.originalPrice ? { originalPrice: product.originalPrice } : {}),
    servesCount: product.servesCount,
    ...(product.isCombo && product.comboItems
      ? {
          comboItems: product.comboItems.map((item) => ({
            name: item.productName || item.productId,
            qty: Number(item.qty || 1),
          })),
        }
      : {}),
  };
}

function toMenuComplementGroup(group) {
  return {
    groupId: group.id,
    name: group.name,
    productIds: group.productIds,
    minSelections: group.minSelections,
    maxSelections: group.maxSelections,
    allowRepeat: group.allowRepeat,
    options: group.options.map((option) => ({
      optionId: option.id,
      name: option.name,
      price: group.pricingMode === 'same_price' ? group.uniformPrice : option.price,
    })),
  };
}

function acceptedPaymentMethods(storefront) {
  const methods = new Set(storefront.paymentMethodsOnDelivery);
  if (storefront.acceptOnlinePix) methods.add('pix');
  return [...methods];
}

/** Same rule as the public tracker: an accepted order is already in the kitchen. */
function publicOrderStatus(order) {
  if (DISCARDED_STATUSES.includes(order.status)) return order.status;
  const status = order.fulfillmentStatus || order.status || 'pending';
  return status === 'accepted' ? 'preparing' : status;
}

function summarizeAddress(order) {
  if (order.deliveryType !== 'delivery') return undefined;
  const { street, number, neighborhood } = order.customerAddressFields || {};
  const line = [[street, number].filter(Boolean).join(', '), neighborhood]
    .filter(Boolean)
    .join(' - ');
  return line || String(order.customerAddress || '').slice(0, 120) || undefined;
}

function toOrderSummary({ id, ...order }) {
  return {
    orderId: id,
    code: order.code,
    status: publicOrderStatus(order),
    createdAt: order.createdAt,
    deliveryType: order.deliveryType,
    addressSummary: summarizeAddress(order),
    items: (order.items || []).map((item) => ({
      productId: item.productId,
      name: item.productName || item.name,
      qty: item.qty,
      unitPrice: item.unitPrice,
      complements: (item.complements || []).map((c) => ({ name: c.optionName, qty: c.qty })),
    })),
    total: order.total,
  };
}

// ----------------------------------------------------------------------
// Registry
// ----------------------------------------------------------------------

function createMcpRegistry({ db, baseUrl, clientIp }) {
  /** Cheap lookup (one read) for tools that do not need the catalog. */
  async function requireStoreIndex(rawSlug) {
    const slug = onlineOrders.normalizeStoreSlug(rawSlug);
    const snap = slug ? await db.doc(`publicStoreIndex/${slug}`).get() : null;
    const data = snap?.exists ? snap.data() : null;
    if (!data?.enterpriseId) throw storeNotFound();
    return { ...data, slug };
  }

  function assertDiscoverable({ enabled, aiDiscoveryEnabled }) {
    if (enabled !== true) throw storeNotFound();
    if (aiDiscoveryEnabled === false) {
      throw new ToolFailure(
        'ai_discovery_disabled',
        'Esta loja não permite atendimento por assistentes de IA.'
      );
    }
  }

  async function requireDiscoverableIndex(slug) {
    const store = await requireStoreIndex(slug);
    if (store.enabled === undefined) {
      const entSnap = await db.doc(`enterprises/${store.enterpriseId}`).get();
      const entData = entSnap?.exists ? entSnap.data() : null;
      const onlineStore = entData?.onlineStore || {};
      assertDiscoverable({
        enabled: onlineStore.enabled,
        aiDiscoveryEnabled: onlineStore.aiDiscoveryEnabled,
      });
      return {
        ...store,
        enabled: onlineStore.enabled === true,
        aiDiscoveryEnabled: onlineStore.aiDiscoveryEnabled !== false,
        storeName: String(entData?.tradeName || entData?.name || store.slug),
      };
    }
    assertDiscoverable(store);
    return store;
  }

  async function loadStorefront(slug) {
    let store;
    try {
      store = await onlineOrders.loadStorefrontForSlugInternal(slug);
    } catch (err) {
      if (err?.code === 'not-found' || err?.code === 'invalid-argument') throw storeNotFound();
      throw err;
    }
    assertDiscoverable(store.onlineStore);
    return store;
  }

  /** The session is always validated against the store named in the call. */
  const findSession = (sessionToken, enterpriseId) =>
    mcpAuth.validateCustomerSession({ db, sessionToken, expectedEnterpriseId: enterpriseId });

  async function requireSession(sessionToken, enterpriseId) {
    const session = await findSession(sessionToken, enterpriseId);
    if (!session) {
      throw new ToolFailure(
        'session_invalid_or_expired',
        'Sessão inválida, expirada ou de outra loja.'
      );
    }
    return session;
  }

  // --------------------------------------------------------------------

  async function searchStores({ query, city, category, limit }) {
    const stores = await discovery.listDiscoverableStoreSummaries();
    const terms = normalizeSearchText(query)
      .split(' ')
      .filter((term) => term && !SEARCH_STOP_WORDS.has(term));
    const cityText = normalizeSearchText(city);
    const categoryText = normalizeSearchText(category);

    const matches = stores
      .map((store) => {
        const name = normalizeSearchText(store.storeName);
        const categories = normalizeSearchText((store.categories || []).join(' '));
        const place = normalizeSearchText([store.neighborhood, store.city, store.state].join(' '));
        const products = normalizeSearchText((store.topProducts || []).map((p) => p.name).join(' '));
        const text = [name, categories, place, products, normalizeSearchText(store.description)].join(' ');
        return {
          store,
          name,
          nameHits: terms.filter((term) => name.includes(term)).length,
          matched:
            terms.every((term) => text.includes(term)) &&
            normalizeSearchText(store.city).includes(cityText) &&
            categories.includes(categoryText),
        };
      })
      .filter(({ matched }) => matched)
      .sort((a, b) => b.nameHits - a.nameHits || a.name.localeCompare(b.name));

    return {
      total: matches.length,
      stores: matches.slice(0, limit || 10).map(({ store }) => toStoreSummary(baseUrl, store)),
      ...(matches.length === 0
        ? { suggestedAction: 'Tente termos mais amplos ou remova os filtros de cidade e categoria.' }
        : {}),
    };
  }

  async function getStoreMenu({ slug: rawSlug, category, search }) {
    const { slug, storefront } = await loadStorefront(rawSlug);
    const categoryText = normalizeSearchText(category);
    const searchText = normalizeSearchText(search);
    const products = storefront.products.filter(
      (product) =>
        normalizeSearchText(product.category).includes(categoryText) &&
        normalizeSearchText(`${product.name} ${product.description || ''}`).includes(searchText)
    );
    const productIds = new Set(products.map((product) => product.id));

    return {
      slug,
      storeName: storefront.storeName,
      description: storefront.description,
      isOpen: storefront.isOpen,
      closedReason: storefront.closedReason,
      openingHours: storefront.openingHours,
      estimatedMinutes: storefront.estimatedMinutes,
      acceptDelivery: storefront.acceptDelivery,
      acceptPickup: storefront.acceptPickup,
      minOrderAmount: storefront.minOrderAmount,
      paymentMethods: acceptedPaymentMethods(storefront),
      loyalty: storefront.loyalty.enabled ? storefront.loyalty : undefined,
      address: storefront.address,
      storeUrl: `${baseUrl}/p/${slug}`,
      categories: [...new Set(storefront.products.map((p) => p.category).filter(Boolean))],
      products: products.map(toMenuProduct),
      complementGroups: storefront.complementGroups
        .filter((group) => group.productIds.some((id) => productIds.has(id)))
        .map(toMenuComplementGroup),
    };
  }

  async function quoteDelivery({ slug, deliveryType, neighborhood, city, lat, lng }) {
    const { storefront } = await loadStorefront(slug);
    const { estimatedMinutes, minOrderAmount, deliveryArea } = storefront;
    if (deliveryType === 'pickup') {
      if (!storefront.acceptPickup) {
        throw new ToolFailure('pickup_disabled', 'Esta loja não está aceitando retiradas.');
      }
      return { deliverable: true, fee: 0, estimatedMinutes, minOrderAmount };
    }
    if (!storefront.acceptDelivery) {
      throw new ToolFailure('delivery_disabled', 'Esta loja não está aceitando entregas.');
    }

    const quote = onlineOrders.resolveDeliveryQuoteServer(deliveryArea, storefront.deliveryFee, {
      neighborhood,
      city,
      // Number(null) is 0, which would be quoted as a real coordinate.
      lat: lat ?? undefined,
      lng: lng ?? undefined,
    });
    const missingNeighborhood = quote.reason === 'neighborhood_not_served' && !neighborhood;
    const reason = missingNeighborhood ? 'neighborhood_missing' : quote.reason;
    const incomplete = missingNeighborhood || reason === 'address_coords_missing';

    let suggestedAction;
    if (incomplete) {
      suggestedAction = `Peça ao cliente ${missingNeighborhood ? 'o bairro' : 'a localização (lat e lng)'} e cote de novo.`;
    } else if (!quote.deliverable) {
      suggestedAction = ERROR_GUIDANCE.out_of_delivery_area;
    }
    return {
      deliverable: quote.deliverable,
      fee: quote.deliverable ? quote.fee : null,
      distanceKm: quote.distanceKm,
      estimatedMinutes,
      minOrderAmount,
      reason,
      suggestedAction,
    };
  }

  async function requestCustomerOtp({ slug: rawSlug, customerPhone }) {
    const { slug, enterpriseId, storeName } = await requireDiscoverableIndex(rawSlug);
    return toToolResult(
      await mcpAuth.requestCustomerOtp({
        db,
        enterpriseId,
        slug,
        storeName,
        customerPhone,
        clientIp,
        sendWhatsappText: (message) => whatsappService.sendDirectWhatsappTextForEnterprise(message),
      })
    );
  }

  async function verifyCustomerOtp({ challengeId, code }) {
    const { enterpriseId, phoneDigits, ...result } = await mcpAuth.verifyCustomerOtp({
      db,
      challengeId,
      code,
    });
    return toToolResult(result);
  }

  async function getCustomerLastOrders({ slug, sessionToken, limit }) {
    const { enterpriseId } = await requireDiscoverableIndex(slug);
    const { phoneDigits } = await requireSession(sessionToken, enterpriseId);
    // Sorted in memory: ordering in the query would require a composite index.
    const snap = await db
      .collection(`enterprises/${enterpriseId}/onlineOrders`)
      .where('customerPhoneDigits', 'in', [phoneDigits, `55${phoneDigits}`])
      .get();
    const orders = snap.docs
      .map((doc) => ({ ...doc.data(), id: doc.id }))
      .filter((order) => !DISCARDED_STATUSES.includes(publicOrderStatus(order)))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, limit || 5)
      .map(toOrderSummary);
    return { orders };
  }

  async function prepareReorderDraft({ slug, sessionToken, orderId }) {
    const { enterpriseId } = await requireDiscoverableIndex(slug);
    const session = await requireSession(sessionToken, enterpriseId);
    return toToolResult(
      await orderDrafts.prepareReorderDraft({ db, baseUrl, slug, session, orderId })
    );
  }

  async function createOrderDraft({ slug, sessionToken, ...input }) {
    const { enterpriseId } = await requireDiscoverableIndex(slug);
    const session = sessionToken ? await requireSession(sessionToken, enterpriseId) : null;
    return toToolResult(await orderDrafts.createOrderDraft({ db, baseUrl, slug, input, session }));
  }

  async function confirmOrderFromDraft({ slug, sessionToken, draftId, paymentMethod, notes }) {
    const { enterpriseId } = await requireDiscoverableIndex(slug);
    const session = await requireSession(sessionToken, enterpriseId);
    return toToolResult(
      await orderDrafts.confirmOrderFromDraft({
        db,
        baseUrl,
        draftId,
        session,
        paymentMethod,
        notes,
      })
    );
  }

  async function resolveOrderPhone({ sessionToken, customerPhone, enterpriseId }) {
    if (!sessionToken && !customerPhone) {
      throw new ToolFailure(
        'missing_customer_identity',
        'Informe sessionToken ou o telefone usado no pedido.'
      );
    }
    const session = sessionToken ? await findSession(sessionToken, enterpriseId) : null;
    if (session) return session.phoneDigits;
    if (customerPhone) return mcpAuth.normalizeBrPhoneDigits(customerPhone);
    return (await requireSession(sessionToken, enterpriseId)).phoneDigits;
  }

  // Customers keep tracking existing orders even if the store later opts out of AI discovery.
  async function getOrderStatus({ slug: rawSlug, orderId, sessionToken, customerPhone }) {
    const { slug, enterpriseId } = await requireStoreIndex(rawSlug);
    const phoneDigits = await resolveOrderPhone({ sessionToken, customerPhone, enterpriseId });

    const snap = DOC_ID_PATTERN.test(orderId)
      ? await db.doc(`enterprises/${enterpriseId}/onlineOrders/${orderId}`).get()
      : null;
    const order = snap?.exists ? snap.data() : null;
    const orderPhone = mcpAuth.normalizeBrPhoneDigits(
      order?.customerPhoneDigits || order?.customerPhone
    );
    // One answer for every mismatch, so order ids cannot be probed.
    if (!order || phoneDigits.length < 10 || orderPhone !== phoneDigits) {
      throw new ToolFailure('order_not_found', 'Pedido não encontrado para este cliente nesta loja.');
    }

    const enterprise = (await db.doc(`enterprises/${enterpriseId}`).get()).data() || {};
    const status = publicOrderStatus(order);
    const finished = status === 'delivered' || DISCARDED_STATUSES.includes(status);
    return {
      orderId,
      code: order.code,
      status,
      deliveryType: order.deliveryType,
      total: order.total,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      scheduledFor: order.scheduledFor,
      rejectedReason: order.rejectedReason,
      estimatedMinutes: finished
        ? undefined
        : Number(enterprise.onlineStore?.estimatedMinutes || 40),
      statusUrl: `${baseUrl}/p/${slug}/order/${orderId}`,
    };
  }

  // --------------------------------------------------------------------

  const tools = [
    {
      name: 'search_stores',
      description:
        'Busca lojas ativas por nome, produto, cidade ou categoria. Use primeiro, para obter o slug exigido pelas demais tools.',
      inputSchema: obj({
        query: str('Texto livre. Ex.: "açaí em Belém".'),
        city: str('Filtra pela cidade.'),
        category: str('Filtra pela categoria do cardápio. Ex.: "Pizza".'),
        limit: int('Máximo de lojas. Padrão: 10.', 1, 20),
      }),
      annotations: { readOnlyHint: true },
      handler: searchStores,
    },
    {
      name: 'get_store_menu',
      description:
        'Retorna o cardápio ao vivo da loja: productId, preços, complementos, horários, modalidades e formas de pagamento.',
      inputSchema: obj(
        {
          slug: SLUG,
          category: str('Filtra pela categoria do produto.'),
          search: str('Filtra por nome ou descrição do produto.'),
        },
        ['slug']
      ),
      annotations: { readOnlyHint: true },
      handler: getStoreMenu,
    },
    {
      name: 'quote_delivery',
      description:
        'Calcula se a loja entrega no endereço, a taxa e o tempo estimado. Conforme a loja, exige o bairro ou lat e lng.',
      inputSchema: obj(
        {
          slug: SLUG,
          deliveryType: DELIVERY_TYPE,
          neighborhood: ADDRESS_FIELDS.properties.neighborhood,
          city: ADDRESS_FIELDS.properties.city,
          lat: ADDRESS_FIELDS.properties.lat,
          lng: ADDRESS_FIELDS.properties.lng,
        },
        ['slug', 'deliveryType']
      ),
      annotations: { readOnlyHint: true },
      handler: quoteDelivery,
    },
    {
      name: 'request_customer_otp',
      description:
        'Envia um código de 6 dígitos ao WhatsApp do cliente, válido por 5 minutos. Use somente com a concordância do cliente. Limite: 3 envios a cada 15 minutos.',
      inputSchema: obj(
        { slug: SLUG, customerPhone: str('Celular do cliente com DDD. Ex.: "91988887777".') },
        ['slug', 'customerPhone']
      ),
      annotations: { readOnlyHint: false, destructiveHint: false },
      handler: requestCustomerOtp,
    },
    {
      name: 'verify_customer_otp',
      description:
        'Valida o código informado pelo cliente e retorna o sessionToken, que vale 30 minutos para essa loja. Limite: 5 tentativas.',
      inputSchema: obj(
        {
          challengeId: str('challengeId retornado por request_customer_otp.'),
          code: str('Código de 6 dígitos informado pelo cliente.'),
        },
        ['challengeId', 'code']
      ),
      annotations: { readOnlyHint: false, destructiveHint: false },
      handler: verifyCustomerOtp,
    },
    {
      name: 'get_customer_last_orders',
      description:
        'Lista os últimos pedidos do cliente autenticado nesta loja, do mais recente ao mais antigo, sem recusados ou cancelados.',
      inputSchema: obj(
        {
          slug: SLUG,
          sessionToken: SESSION_TOKEN,
          limit: int('Máximo de pedidos. Padrão: 5.', 1, 10),
        },
        ['slug', 'sessionToken']
      ),
      annotations: { readOnlyHint: true },
      handler: getCustomerLastOrders,
    },
    {
      name: 'prepare_reorder_draft',
      description:
        'Monta um rascunho repetindo um pedido anterior com preços e disponibilidade atuais. Mostre warnings e total ao cliente antes de confirmar.',
      inputSchema: obj(
        {
          slug: SLUG,
          sessionToken: SESSION_TOKEN,
          orderId: str('Pedido a repetir. Sem ele, usa o mais recente.'),
        },
        ['slug', 'sessionToken']
      ),
      annotations: { readOnlyHint: false, destructiveHint: false },
      handler: prepareReorderDraft,
    },
    {
      name: 'create_order_draft',
      description:
        'Monta um rascunho de pedido, válido por 2 horas, e retorna totais e o checkoutUrl para o cliente revisar e finalizar. Não cria o pedido. Com sessionToken, pode ser confirmado no chat.',
      inputSchema: obj(
        {
          slug: SLUG,
          items: {
            type: 'array',
            description: 'Itens do pedido.',
            minItems: 1,
            maxItems: 50,
            items: ORDER_ITEM,
          },
          deliveryType: DELIVERY_TYPE,
          customerName: str('Nome do cliente. Obrigatório para confirmar no chat.'),
          customerPhone: str('Celular com DDD. Ignorado quando há sessionToken.'),
          customerAddressFields: ADDRESS_FIELDS,
          paymentMethod: PAYMENT_METHOD,
          notes: str('Observações gerais do pedido.'),
          sessionToken: SESSION_TOKEN,
        },
        ['slug', 'items', 'deliveryType']
      ),
      annotations: { readOnlyHint: false, destructiveHint: false },
      handler: createOrderDraft,
    },
    {
      name: 'confirm_order_from_draft',
      description:
        'Cria o pedido real na loja a partir do rascunho. Só chame após o cliente aprovar itens, total e forma de pagamento. É seguro repetir com o mesmo draftId: nunca duplica o pedido. Se retornar draft_confirming, aguarde retryAfterSeconds e repita com o mesmo draftId.',
      inputSchema: obj(
        {
          slug: SLUG,
          sessionToken: SESSION_TOKEN,
          draftId: str('draftId retornado por create_order_draft ou prepare_reorder_draft.'),
          paymentMethod: {
            ...PAYMENT_METHOD,
            description: `${PAYMENT_METHOD.description} Obrigatória se o rascunho não tiver paymentMethod; quando informada, substitui a do rascunho.`,
          },
          notes: str('Observações gerais. Quando informadas, substituem as do rascunho.'),
        },
        ['slug', 'sessionToken', 'draftId']
      ),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      handler: confirmOrderFromDraft,
    },
    {
      name: 'get_order_status',
      description:
        'Consulta o andamento de um pedido. Exige orderId e também sessionToken válido ou o telefone exato usado no pedido.',
      inputSchema: obj(
        {
          slug: SLUG,
          orderId: str('orderId retornado na confirmação (não é o código curto do pedido).'),
          sessionToken: SESSION_TOKEN,
          customerPhone: str('Celular com DDD usado no pedido. Alternativa ao sessionToken.'),
        },
        ['slug', 'orderId']
      ),
      annotations: { readOnlyHint: true },
      handler: getOrderStatus,
    },
  ].map((tool) => ({ ...tool, handler: withToolErrors(tool.handler) }));

  // --------------------------------------------------------------------

  async function readStoreMenuText(encodedSlug) {
    try {
      const { slug, storefront } = await loadStorefront(decodeURIComponent(encodedSlug));
      return renderStoreLlmsTxt({ baseUrl, slug, store: storefront });
    } catch (err) {
      if (err instanceof ToolFailure || err instanceof URIError) return null;
      throw err;
    }
  }

  /** Returns null for unknown URIs and for stores that are not publicly discoverable. */
  async function readResource(uri) {
    let text = null;
    const storeMatch = uri.match(/^store:\/\/([^/]+)\/llms\.txt$/);
    if (uri === 'stores://directory') {
      const stores = await discovery.listDiscoverableStoreSummaries();
      text = renderPlatformLlmsTxt({ baseUrl, stores });
    } else if (storeMatch) {
      text = await readStoreMenuText(storeMatch[1]);
    }
    return text === null ? null : { uri, mimeType: 'text/markdown', text };
  }

  return {
    instructions: INSTRUCTIONS,
    tools,
    resources: [
      {
        uri: 'stores://directory',
        name: 'Diretório de lojas',
        description: 'Lojas ativas com links para os cardápios.',
        mimeType: 'text/markdown',
      },
    ],
    resourceTemplates: [
      {
        uriTemplate: 'store://{slug}/llms.txt',
        name: 'Cardápio da loja',
        description: 'Informações e cardápio ao vivo de uma loja em Markdown.',
        mimeType: 'text/markdown',
      },
    ],
    readResource,
  };
}

module.exports = { createMcpRegistry };
