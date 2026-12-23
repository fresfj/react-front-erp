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

function stripTrailingSlash(url) {
  return String(url || '').replace(/\/+$/, '');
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
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
    'User-agent: GPTBot',
    'Allow: /',
    '',
    'User-agent: Google-Extended',
    'Allow: /',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    '',
    'User-agent: ClaudeBot',
    'Allow: /',
    '',
    'User-agent: Applebot',
    'Allow: /',
  ];
  if (origin) {
    lines.push('', `Sitemap: ${origin}/sitemap.xml`);
  }
  return `${lines.join('\n')}\n`;
}

function renderPlatformLlmsTxt({ baseUrl, stores }) {
  const origin = stripTrailingSlash(baseUrl);
  const visible = filterDiscoverableStores(stores).sort((a, b) =>
    String(a.storeName || a.slug).localeCompare(String(b.storeName || b.slug), 'pt-BR')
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
      const location = [store.city, store.state].filter(Boolean).join(' - ');
      const modes = [
        store.acceptDelivery !== false ? 'Delivery' : '',
        store.acceptPickup !== false ? 'Retirada' : '',
      ].filter(Boolean);
      const cats = Array.isArray(store.categories) && store.categories.length > 0
        ? store.categories.slice(0, 6).join(', ')
        : '';
      const meta = [cats, modes.join(' e ')].filter(Boolean).join(' — ');
      const label = location ? `${store.storeName} (${location})` : store.storeName;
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
    const loc = [store.neighborhood, store.city, store.state].filter(Boolean).join(', ');
    lines.push(`## ${store.storeName} (\`${store.slug}\`)`);
    if (loc) lines.push(`- Localização: ${loc}`);
    if (store.description) lines.push(`- Descrição: ${store.description}`);
    lines.push(`- Cardápio Markdown completo: ${origin}/p/${store.slug}/llms.txt`);
    lines.push(`- Vitrine web: ${origin}/p/${store.slug}?utm_source=ai_agent&utm_medium=llms_full`);
    if (Array.isArray(store.topProducts) && store.topProducts.length > 0) {
      lines.push('- Principais itens:');
      store.topProducts.slice(0, 10).forEach((item) => {
        lines.push(`  - ${item.name} — ${formatBrl(item.price)}`);
      });
    }
    lines.push('');
  });

  return `${lines.join('\n')}\n`;
}

function renderStoreLlmsTxt({ baseUrl, slug, store }) {
  const origin = stripTrailingSlash(baseUrl);
  const storeUrl = `${origin}/p/${slug}`;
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
    `# ${store.storeName}`,
    '',
    `> ${store.description || `Cardápio online oficial de ${store.storeName}.`}`,
    '',
    '## Informações da Loja',
    `- Slug MCP: \`${slug}\``,
    `- Status agora: ${store.isOpen ? 'Aberta agora' : `Fechada no momento (${store.closedReason || 'fora do horário'})`}`,
    `- Modalidades: ${modes.join(', ') || 'Consultar'}`,
    `- Tempo médio estimado: ${Number(store.estimatedMinutes || 40)} min`,
    `- Pedido mínimo: ${formatBrl(store.minOrderAmount || 0)}`,
    `- Taxa de entrega base: ${formatBrl(store.deliveryFee || 0)}`,
    `- Formas de pagamento: ${payments.join(', ') || 'Consultar'}`,
    `- Vitrine web: ${storeUrl}?utm_source=ai_agent&utm_medium=llms_txt`,
  ];

  if (store.address && (store.address.street || store.address.city)) {
    const addrLine = [
      [store.address.street, store.address.number].filter(Boolean).join(', '),
      store.address.neighborhood,
      [store.address.city, store.address.state].filter(Boolean).join(' - '),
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
    const reward = store.loyalty.rewardDescription || 'desconto ou brinde exclusivo';
    lines.push(`- Fidelidade: a cada ${store.loyalty.stampsGoal} pedidos elegíveis, ganhe ${reward}.`);
  }

  lines.push('', '## Cardápio');

  const products = Array.isArray(store.products) ? store.products : [];
  const groups = Array.isArray(store.complementGroups) ? store.complementGroups : [];
  const byCategory = new Map();
  products.forEach((p) => {
    const cat = String(p.category || 'Outros').trim() || 'Outros';
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(p);
  });

  const orderedCats = [
    ...(Array.isArray(store.categoryOrder) ? store.categoryOrder : []).filter((c) => byCategory.has(c)),
    ...Array.from(byCategory.keys()).filter(
      (c) => !(Array.isArray(store.categoryOrder) && store.categoryOrder.includes(c))
    ),
  ];

  orderedCats.forEach((cat) => {
    lines.push('', `### ${cat}`);
    byCategory.get(cat).forEach((p) => {
      const priceText =
        p.promoActive && Number(p.originalPrice) > Number(p.salePrice)
          ? `de ${formatBrl(p.originalPrice)} por ${formatBrl(p.salePrice)}`
          : formatBrl(p.salePrice);
      lines.push(`- **${p.name}** (\`productId: ${p.id}\`) — ${priceText}`);
      if (p.description) lines.push(`  - ${p.description}`);
      if (p.servesCount) lines.push(`  - Serve ${p.servesCount} pessoa(s)`);

      const linked = groups.filter(
        (g) => Array.isArray(g.productIds) && g.productIds.includes(p.id) && Array.isArray(g.options) && g.options.length > 0
      );
      linked.forEach((g) => {
        const opts = g.options
          .map((o) =>
            Number(o.price || 0) > 0
              ? `${o.name} (+${formatBrl(o.price)})`
              : o.name
          )
          .join(', ');
        lines.push(`  - ${g.name} (min ${Number(g.minSelect || 0)}, máx ${Number(g.maxSelect || 1)}): ${opts}`);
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
    description: 'Servidor MCP remoto para descoberta de lojas/cardápios, recompra do último pedido e checkout 1-clique.',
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
};