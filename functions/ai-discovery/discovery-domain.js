// ----------------------------------------------------------------------
// Pure Renderers for AI Discovery (llms.txt, llms-full.txt, sitemap, robots)
// ----------------------------------------------------------------------

const DAY_LABELS_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const PAYMENT_LABELS_PT = {
  pix: 'PIX',
  cash: 'Dinheiro',
  credit_card: 'Cartão de Crédito',
  debit_card: 'Cartão de Débito',
};

const NAMED_AI_BOTS = [
  'OAI-SearchBot',
  'GPTBot',
  'Google-Extended',
  'PerplexityBot',
  'ClaudeBot',
  'Applebot',
];

function stripTrailingSlash(url) {
  return String(url || '').replace(/\/+$/, '');
}

function sanitizeMdInline(value) {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

function formatBrl(value) {
  const num = Number(value || 0);
  return `R$ ${num.toFixed(2).replace('.', ',')}`;
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function storeDisplayName(store) {
  return sanitizeMdInline(store?.storeName || store?.slug || '');
}

function complementMinMax(group) {
  const min =
    group.minSelections !== undefined && group.minSelections !== null
      ? Number(group.minSelections)
      : Number(group.minSelect ?? 0);
  const max =
    group.maxSelections !== undefined && group.maxSelections !== null
      ? Number(group.maxSelections)
      : Number(group.maxSelect ?? 1);
  return { min, max };
}

function complementOptionUnitPrice(group, option) {
  if (group.pricingMode === 'same_price') {
    return Number(group.uniformPrice || 0);
  }
  return Number(option.price || 0);
}

function filterDiscoverableStores(stores) {
  return (Array.isArray(stores) ? stores : []).filter(
    (s) => s && s.enabled === true && s.aiDiscoveryEnabled !== false && s.slug
  );
}

function renderRobotsTxt(baseUrl) {
  const origin = stripTrailingSlash(baseUrl);
  const lines = [
    'User-agent: *',
    'Allow: /p/',
    'Allow: /s/',
    'Allow: /llms.txt',
    'Allow: /llms-full.txt',
    'Allow: /sitemap.xml',
    'Disallow: /dashboard/',
    'Disallow: /auth/',
    '',
  ];

  NAMED_AI_BOTS.forEach((bot) => {
    lines.push(`User-agent: ${bot}`, 'Allow: /', 'Disallow: /dashboard/', 'Disallow: /auth/', '');
  });

  if (origin) {
    lines.push(`Sitemap: ${origin}/sitemap.xml`);
  }
  return `${lines.join('\n')}\n`;
}

function renderPlatformLlmsTxt({ baseUrl, stores }) {
  const origin = stripTrailingSlash(baseUrl);
  const visible = filterDiscoverableStores(stores).sort((a, b) =>
    storeDisplayName(a).localeCompare(storeDisplayName(b), 'pt-BR')
  );

  const lines = [
    '# Cardápios Online & Pedidos via Agente IA',
    '',
    '> Diretório multi-tenant de lojas, cardápios estruturados em tempo real e pedidos assistidos por IA via Model Context Protocol (MCP).',
    '',
    '## Agentes IA & Servidor MCP',
    `- Endpoint MCP (Streamable HTTP JSON-RPC 2.0): POST ${origin}/mcp`,
    `- Descoberta MCP: ${origin}/.well-known/mcp/server-card.json`,
    `- Catálogo consolidado: ${origin}/llms-full.txt`,
    '- Fluxo recomendado: `search_stores` -> `get_store_menu` -> `quote_delivery` -> `create_order_draft` (link 1-clique) ou `request_customer_otp` + `verify_customer_otp` + `prepare_reorder_draft` / `confirm_order_from_draft`.',
    '',
    `## Lojas Disponíveis (${visible.length})`,
  ];

  if (visible.length === 0) {
    lines.push('- Nenhuma loja pública ativa no momento.');
  } else {
    visible.forEach((store) => {
      const name = storeDisplayName(store);
      const city = sanitizeMdInline(store.city);
      const state = sanitizeMdInline(store.state);
      const location = [city, state].filter(Boolean).join(' - ');
      const modes = [
        store.acceptDelivery !== false ? 'Delivery' : '',
        store.acceptPickup !== false ? 'Retirada' : '',
      ].filter(Boolean);
      const cats =
        Array.isArray(store.categories) && store.categories.length > 0
          ? store.categories
              .slice(0, 6)
              .map((c) => sanitizeMdInline(c))
              .join(', ')
          : '';
      const meta = [cats, modes.join(' e ')].filter(Boolean).join(' — ');
      const label = location ? `${name} (${location})` : name;
      lines.push(
        `- [${label}](${origin}/p/${store.slug}/llms.txt)${meta ? `: ${meta}` : ''}. Vitrine: ${origin}/p/${store.slug}`
      );
    });
  }

  return `${lines.join('\n')}\n`;
}

function renderPlatformLlmsFullTxt({ baseUrl, stores }) {
  const origin = stripTrailingSlash(baseUrl);
  const visible = filterDiscoverableStores(stores).slice(0, 100);
  const lines = [
    '# Catálogo Consolidado de Lojas (llms-full)',
    '',
    `> Endpoint MCP para pedidos em tempo real: POST ${origin}/mcp`,
    '',
  ];

  visible.forEach((store) => {
    const name = storeDisplayName(store);
    const loc = [store.neighborhood, store.city, store.state]
      .map((part) => sanitizeMdInline(part))
      .filter(Boolean)
      .join(', ');
    const modes = [
      store.acceptDelivery !== false ? 'Delivery' : '',
      store.acceptPickup !== false ? 'Retirada' : '',
    ].filter(Boolean);
    lines.push(`## ${name} (\`${store.slug}\`)`);
    if (loc) lines.push(`- Localização: ${loc}`);
    if (modes.length > 0) lines.push(`- Modalidades: ${modes.join(', ')}`);
    if (store.description) lines.push(`- Descrição: ${sanitizeMdInline(store.description)}`);
    lines.push(`- Cardápio Markdown completo: ${origin}/p/${store.slug}/llms.txt`);
    lines.push(`- Vitrine web: ${origin}/p/${store.slug}?utm_source=ai_agent&utm_medium=llms_full`);
    if (Array.isArray(store.topProducts) && store.topProducts.length > 0) {
      lines.push('- Principais itens:');
      store.topProducts.slice(0, 10).forEach((item) => {
        lines.push(`  - ${sanitizeMdInline(item.name)} — ${formatBrl(item.price)}`);
      });
    }
    lines.push('');
  });

  return `${lines.join('\n')}\n`;
}

function renderStoreLlmsTxt({ baseUrl, slug, store }) {
  const origin = stripTrailingSlash(baseUrl);
  const storeUrl = `${origin}/p/${slug}`;
  const displayName = storeDisplayName(store);
  const modes = [
    store.acceptDelivery !== false ? 'Delivery' : '',
    store.acceptPickup !== false ? 'Retirada no balcão' : '',
  ].filter(Boolean);

  const payments = Array.from(
    new Set([
      ...(store.acceptOnlinePix ? ['PIX Online'] : []),
      ...(Array.isArray(store.paymentMethodsOnDelivery)
        ? store.paymentMethodsOnDelivery.map((m) => PAYMENT_LABELS_PT[m] || m)
        : []),
    ])
  );

  const lines = [
    `# ${displayName}`,
    '',
    `> ${sanitizeMdInline(store.description) || `Cardápio online oficial de ${displayName}.`}`,
    '',
    '## Informações da Loja',
    `- Slug MCP: \`${slug}\``,
    `- Status agora: ${store.isOpen ? 'Aberta agora' : `Fechada no momento (${sanitizeMdInline(store.closedReason) || 'fora do horário'})`}`,
    `- Modalidades: ${modes.join(', ') || 'Consultar'}`,
    `- Tempo médio estimado: ${Number(store.estimatedMinutes || 40)} min`,
    `- Pedido mínimo: ${formatBrl(store.minOrderAmount || 0)}`,
    `- Taxa de entrega base: ${formatBrl(store.deliveryFee || 0)}`,
    `- Formas de pagamento: ${payments.join(', ') || 'Consultar'}`,
    `- Vitrine web: ${storeUrl}?utm_source=ai_agent&utm_medium=llms_txt`,
  ];

  if (store.address && (store.address.street || store.address.city)) {
    const addrLine = [
      [sanitizeMdInline(store.address.street), sanitizeMdInline(store.address.number)]
        .filter(Boolean)
        .join(', '),
      sanitizeMdInline(store.address.neighborhood),
      [sanitizeMdInline(store.address.city), sanitizeMdInline(store.address.state)]
        .filter(Boolean)
        .join(' - '),
    ]
      .filter(Boolean)
      .join(' · ');
    if (addrLine) lines.push(`- Endereço: ${addrLine}`);
  }

  if (Array.isArray(store.openingHours) && store.openingHours.length > 0) {
    const schedule = store.openingHours
      .map((h) =>
        h.closed
          ? `${DAY_LABELS_PT[Number(h.day)] || h.day}: fechado`
          : `${DAY_LABELS_PT[Number(h.day)] || h.day}: ${h.open}-${h.close}`
      )
      .join(' | ');
    lines.push(`- Horários: ${schedule}`);
  }

  if (store.loyalty?.enabled) {
    const reward =
      sanitizeMdInline(store.loyalty.rewardDescription) || 'desconto ou brinde exclusivo';
    lines.push(`- Fidelidade: a cada ${store.loyalty.stampsGoal} pedidos elegíveis, ganhe ${reward}.`);
  }

  lines.push('', '## Cardápio');

  const products = Array.isArray(store.products) ? store.products : [];
  const groups = Array.isArray(store.complementGroups) ? store.complementGroups : [];
  const byCategory = new Map();
  products.forEach((p) => {
    const cat = sanitizeMdInline(String(p.category || 'Outros').trim() || 'Outros') || 'Outros';
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(p);
  });

  const seenCats = new Set();
  const rawOrder = Array.isArray(store.categoryOrder) ? store.categoryOrder : [];
  const orderedFromConfig = rawOrder
    .map((c) => sanitizeMdInline(c))
    .filter((c) => {
      if (!c || !byCategory.has(c) || seenCats.has(c)) return false;
      seenCats.add(c);
      return true;
    });

  const orderedCats = [
    ...orderedFromConfig,
    ...Array.from(byCategory.keys()).filter((c) => !seenCats.has(c)),
  ];

  orderedCats.forEach((cat) => {
    lines.push('', `### ${cat}`);
    byCategory.get(cat).forEach((p) => {
      const priceText =
        p.promoActive && Number(p.originalPrice) > Number(p.salePrice)
          ? `de ${formatBrl(p.originalPrice)} por ${formatBrl(p.salePrice)}`
          : formatBrl(p.salePrice);
      lines.push(
        `- **${sanitizeMdInline(p.name)}** (\`productId: ${p.id}\`) — ${priceText}`
      );
      if (p.description) lines.push(`  - ${sanitizeMdInline(p.description)}`);

      if (p.isCombo === true && Array.isArray(p.comboItems) && p.comboItems.length > 0) {
        p.comboItems.forEach((ci) => {
          const qty = Number(ci.qty || 1);
          const itemName = sanitizeMdInline(ci.productName || ci.productId || 'Item');
          lines.push(`  - Combo inclui: ${qty}x ${itemName}`);
        });
      }

      if (p.servesCount) lines.push(`  - Serve ${p.servesCount} pessoa(s)`);

      const linked = groups.filter(
        (g) =>
          Array.isArray(g.productIds) &&
          g.productIds.includes(p.id) &&
          Array.isArray(g.options) &&
          g.options.length > 0
      );
      linked.forEach((g) => {
        const { min, max } = complementMinMax(g);
        const opts = g.options
          .map((o) => {
            const unitPrice = complementOptionUnitPrice(g, o);
            const optName = sanitizeMdInline(o.name);
            return unitPrice > 0 ? `${optName} (+${formatBrl(unitPrice)})` : optName;
          })
          .join(', ');
        lines.push(
          `  - ${sanitizeMdInline(g.name)} (min ${min}, máx ${max}): ${opts}`
        );
      });
    });
  });

  lines.push(
    '',
    '## Como Pedir via Agente IA (MCP)',
    `- Endpoint MCP: POST ${origin}/mcp`,
    `- Novo pedido (link 1-clique): chame \`create_order_draft\` com \`slug: "${slug}"\` e os \`productId\` desejados.`,
    `- Repetir último pedido: chame \`request_customer_otp\` -> \`verify_customer_otp\` -> \`prepare_reorder_draft\` -> \`confirm_order_from_draft\` (ou entregue o \`checkoutUrl\` ao cliente).`,
    `- Link direto para o cliente: ${storeUrl}?utm_source=ai_agent&utm_medium=llms_txt`
  );

  return `${lines.join('\n')}\n`;
}

function renderSitemapXml({ baseUrl, stores }) {
  const origin = stripTrailingSlash(baseUrl);
  const visible = filterDiscoverableStores(stores);
  const entries = [];

  visible.forEach((store) => {
    const lastmod = store.updatedAt ? String(store.updatedAt).slice(0, 10) : new Date().toISOString().slice(0, 10);
    [
      { loc: `${origin}/p/${store.slug}`, priority: '1.0' },
      { loc: `${origin}/p/${store.slug}/llms.txt`, priority: '0.8' },
      { loc: `${origin}/s/${store.slug}`, priority: '0.7' },
    ].forEach((u) => {
      entries.push(
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${escapeXml(lastmod)}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
      );
    });
  });

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

function buildMcpServerCard({ baseUrl }) {
  const origin = stripTrailingSlash(baseUrl);
  return {
    name: 'erp-minimals-storefront-mcp',
    version: '1.0.0',
    description:
      'Servidor MCP remoto para descoberta de lojas/cardápios, recompra do último pedido e checkout 1-clique.',
    transport: 'streamable-http',
    endpoint: `${origin}/mcp`,
    llmsUrl: `${origin}/llms.txt`,
    authentication: {
      publicDiscovery: 'none',
      customerHistoryAndDirectOrder: 'whatsapp-otp-session',
    },
    tools: [
      'search_stores',
      'get_store_menu',
      'quote_delivery',
      'request_customer_otp',
      'verify_customer_otp',
      'get_customer_last_orders',
      'prepare_reorder_draft',
      'create_order_draft',
      'confirm_order_from_draft',
      'get_order_status',
    ],
  };
}

module.exports = {
  renderRobotsTxt,
  renderPlatformLlmsTxt,
  renderPlatformLlmsFullTxt,
  renderStoreLlmsTxt,
  renderSitemapXml,
  buildMcpServerCard,
  sanitizeMdInline,
};