# Plano de Implementação — Fatia 2: Telemetria da Vitrine & `/dashboard/menu-analytics`

**Spec de referência:** `docs/superpowers/specs/2026-12-23-menu-analytics-storefront-telemetry-slice2-design.md`
**Data:** 2026-12-23

---

## Mapa de Tarefas (8 Tasks)

### Task 1 — Backend de Telemetria (`functions/storefront-telemetry.js`, `functions/index.js`, `functions/online-orders.js`) + `firestore.rules`
- Criar `functions/storefront-telemetry.js`:
  - `getBrazilDateKey(date = new Date())` (`America/Sao_Paulo` → `'YYYY-MM-DD'`).
  - `sanitizeProductId(raw)` (regex `/^[a-zA-Z0-9_-]{1,64}$/`).
  - `aggregateStorefrontEvents(rawEvents)` (função pura testável que consolida lote de até 50 eventos em incrementos de `menuViews`, `uniqueSessions`, `productViews`, `addToCartCount`, `checkoutStarts` e mapa por `productId`).
  - `recordOrderPlacedTelemetry(db, enterpriseId, items, date)` (não-bloqueante, incrementa `ordersPlaced` e `products.{id}.orders`).
  - Handler `handlers.trackStorefrontEvents` para o router `erpActions` (valida `slug` via `publicStoreIndex/{slug}`, aplica `FieldValue.increment` em `enterprises/{enterpriseId}/storefrontAnalyticsDaily/{YYYY-MM-DD}`).
- Registrar `...storefrontTelemetry.handlers` em `ERP_ACTION_HANDLERS` (`functions/index.js`).
- Chamar `recordOrderPlacedTelemetry(...)` (com `try/catch` não-bloqueante) ao final de `placeOnlineOrder` em `functions/online-orders.js`.
- Atualizar `firestore.rules`:
  - Adicionar `match /enterprises/{enterpriseId}/storefrontAnalyticsDaily/{dateId}` (`allow read: if erpHasPerm(enterpriseId, 'dre') || erpHasPerm(enterpriseId, 'products'); allow write: if false;`).
  - Estender leitura de `onlineOrders/{id}` para incluir `|| erpHasPerm(enterpriseId, 'dre') || erpHasPerm(enterpriseId, 'products')`.
- Criar teste unitário `functions/__tests__/storefront-telemetry.test.js` (executado com `node --test`).
- Verificar: `node --check functions/storefront-telemetry.js functions/index.js functions/online-orders.js && node --test functions/__tests__/storefront-telemetry.test.js`.

### Task 2 — Camada Firestore Client + Coletor da Vitrine + Instrumentação (`/p/:slug/*`)
- Criar `src/api/firestore/storefront-analytics.ts`:
  - Tipos `StorefrontProductDailyMetrics`, `StorefrontAnalyticsDailyDoc`, `StorefrontTelemetryEventInput`.
  - `listStorefrontAnalyticsDaily(enterpriseId, options?: { startDate?: string; endDate?: string })`: lê `enterprises/{enterpriseId}/storefrontAnalyticsDaily` filtrando pelo intervalo de datas (`documentId()` / `date`).
  - `trackStorefrontEventsCf(slug, events)`: invoca `erpActions` com `action: 'trackStorefrontEvents'`.
- Criar `src/sections/public-store/public-telemetry.ts` + `src/sections/public-store/__tests__/public-telemetry.test.ts`:
  - Fila com batching (flush em `3000ms` ou `10` eventos ou `visibilitychange`/`pagehide`).
  - Deduplicação de sessão diária em `sessionStorage` (`erp:sf:session:{slug}:{YYYY-MM-DD}`).
  - Funções `trackMenuView(slug)`, `trackProductView(slug, productId)`, `trackAddToCart(slug, productId, qty)`, `trackCheckoutStart(slug)`, `flushStorefrontTelemetry()`.
  - 100% resiliente (`try/catch`, zero impacto na UI).
- Instrumentar os 3 pontos na vitrine:
  - `src/sections/public-store/view/public-storefront-view.tsx` (`trackMenuView`, `trackAddToCart` no reorder, `trackCheckoutStart` ao abrir dialog de mesa).
  - `src/sections/public-store/view/public-product-detail-view.tsx` (`trackProductView`, `trackAddToCart` em nova adição).
  - `src/sections/public-store/view/public-checkout-view.tsx` (`trackCheckoutStart` ao entrar com itens, `trackAddToCart` no upsell).

### Task 3 — Domínio Analítico Puro: Funil, Matriz Visualização × Conversão e Mais/Menos Vendem
- Criar `src/sections/overview/erp/menu-analytics.ts` + `src/sections/overview/erp/menu-analytics.test.ts`:
  - `computeMenuFunnel(dailyDocs, onlineOrders, bounds)` — retorna as 5 etapas, taxas etapa-a-etapa, conversão geral, maior gargalo de abandono e série diária (`date`, `menuViews`, `productViews`, `orders`).
  - `computeMenuProductConversion({ products, dailyDocs, onlineOrders, bounds })` — retorna lista completa (todos `active && showOnline === true` + itens com atividade no período), medianas, classificação nos 4 quadrantes (`champion`, `high_views_low_conversion`, `promising`, `low_result`), contagens por quadrante, `topSelling` (Top 10) e `leastSelling` (Top 10 ativos online).
  - Helpers `filterDailyDocsByBounds(dailyDocs, bounds)` com matching exato por `YYYY-MM-DD`.

### Task 4 — Domínio Analítico Puro: Adicionais / Complementos + Hook SWR Dedicado
- Criar `src/sections/overview/erp/complement-analytics.ts` + `src/sections/overview/erp/complement-analytics.test.ts`:
  - `computeComplementAnalytics({ onlineOrders, complementGroups, bounds })`:
    - `totalOrders`, `ordersWithComplements`, `adoptionRatePercent`, `complementsRevenue`, `complementsRevenueSharePercent`.
    - `avgTicketWithComplements`, `avgTicketWithoutComplements`, `ticketLiftAmount`, `ticketLiftPercent`.
    - `groups` (ranking por grupo) e `options` (ranking por opção com flag `activeInCatalog`).
- Criar `src/sections/overview/erp/use-menu-analytics-data.ts`:
  - Hook SWR com cache por `enterpriseId` (TTL 2 min + refresh manual) carregando apenas `products`, `complementGroups`, `onlineOrders`, `storefrontAnalyticsDaily` (últimos 65 dias) e `onlineStoreSlug` (`getEnterprise`), totalmente compatível com operadores de permissão `products` ou `dre`.

### Task 5 — i18n (`pt`, `en`, `es`) + Rotas, Paths e Navegação
- Adicionar `nav.menuAnalytics` e bloco `menuAnalytics.*` em:
  - `src/locales/langs/pt/common.json`
  - `src/locales/langs/en/common.json`
  - `src/locales/langs/es/common.json`
- Registrar rota em:
  - `src/routes/paths.ts` (`paths.dashboard.general.menuAnalytics`)
  - `src/pages/dashboard/menu-analytics.tsx`
  - `src/routes/sections/dashboard.tsx` (`PermissionGuard permission={['dre', 'products']}`)
  - `src/layouts/config-nav-dashboard.tsx` (item `Cardápio Digital` em `overviewItems`).

### Task 6 — Componentes Visuais da Tela (`/dashboard/menu-analytics`)
Criar em `src/sections/overview/erp/components/`:
- `menu-funnel-card.tsx`: 5 barras horizontais do funil + taxas etapa-a-etapa + callout do maior gargalo com dica acionável.
- `menu-traffic-trend-chart.tsx`: gráfico ApexCharts diário (`Visitas` × `Visualizações de Item` × `Pedidos`).
- `menu-top-bottom-card.tsx`: card com `<Tabs>` alternando `Mais vendem (Top 10)` e `Menos vendem / Sem saída (Top 10)` com link direto para editar produto.
- `menu-product-conversion-table-card.tsx`: tabela paginada com busca, filtro por categoria, filtro por quadrante (sincronizado com os 4 cards de resumo), ordenação clicável e exportação CSV + XLSX.
- `menu-complements-card.tsx`: comparativo de ticket médio (`com × sem adicionais`), taxa de adesão, tabs `Por Opção` / `Por Grupo`, paginação, exportação CSV + XLSX e `ActionableEmptyState`.

### Task 7 — Montagem da View Principal (`overview-menu-analytics-view.tsx`)
- Criar `src/sections/overview/erp/view/overview-menu-analytics-view.tsx`:
  - Header com breadcrumb, botão rápido "Abrir cardápio" (`/p/:slug`) e `PeriodFilterBar`.
  - Banner transparente quando telemetria está recém-ativada (`menuViews === 0` e há `onlineOrders > 0`).
  - 5 KPIs (`ErpKpiCard` com `ScopeChip` e variação vs. período anterior).
  - Grid com `MenuFunnelCard` + `MenuTrafficTrendChart`.
  - 4 cards/chips clicáveis de Quadrante + `MenuTopBottomCard`.
  - `MenuProductConversionTableCard` (integrada ao filtro de quadrante clicado).
  - `MenuComplementsCard`.

### Task 8 — Gate Final de Qualidade, Testes e Ledger SDD
- Executar:
  1. `node --check functions/storefront-telemetry.js functions/index.js functions/online-orders.js`
  2. `node --test functions/__tests__/storefront-telemetry.test.js`
  3. `./node_modules/.bin/vitest run`
  4. `./node_modules/.bin/eslint --fix` + `./node_modules/.bin/eslint --max-warnings=0` em todos os arquivos alterados/criados
  5. `./node_modules/.bin/tsc --noEmit`
  6. `yarn check:amplify --skip-build`
- Atualizar ledger local `.superpowers/sdd/progress-2026-12-23-dashboards-slice2.md`.
- Informar comandos de deploy necessários (`firestore:rules` + `functions:erpActions,functions:placeOnlineOrder`).
