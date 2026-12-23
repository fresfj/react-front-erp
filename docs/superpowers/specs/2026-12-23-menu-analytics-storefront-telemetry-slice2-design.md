# Spec — Fatia 2: Telemetria da Vitrine & `/dashboard/menu-analytics`

**Data:** 2026-12-23
**Escopo:** Instrumentação de telemetria leve na vitrine pública (`/p/:slug/*`), agregação diária server-side no router `erpActions`, camada Firestore + regras de segurança e nova tela analítica `/dashboard/menu-analytics` (Cardápio: Visualização × Conversão, Funil, Classificação por Produto, Mais/Menos Vendem e Desempenho de Adicionais/Complementos).
**Metodologia:** Superpowers SDD (Fatia 2 de 3).

---

## 1. Objetivo

Dar ao gestor e responsável de cardápio visibilidade completa de como o **Cardápio Digital (`/p/:slug/*`)** converte visitas em pedidos, respondendo:
1. Onde o cliente abandona o funil (`Visita ao Cardápio → Visualizou Produto → Adicionou à Sacola → Iniciou Checkout → Pedido Concluído`)?
2. Quais produtos têm **alta visualização mas baixa conversão** (foto/preço/descrição precisando de ajuste), quais são **Campeões** (alta demanda + boa conversão), quais são **Promissores** (boa conversão mas pouca exposição) e quais têm **Pouco resultado / Encalhados** (incluindo itens com `0` vendas ou `0` cliques)?
3. Quais **Adicionais / Complementos** mais geram receita extra, qual a taxa de adesão (% dos pedidos com adicionais) e qual o impacto no ticket médio (`com adicionais` × `sem adicionais`)?

---

## 2. Decisões Travadas (Aprovadas)

1. **Armazenamento por Agregação Diária (sem novo container Cloud Run):**
   - Coleção: `enterprises/{enterpriseId}/storefrontAnalyticsDaily/{YYYY-MM-DD}` (data no fuso `America/Sao_Paulo`).
   - Ingestão pública via nova ação **`trackStorefrontEvents`** no router consolidado **`erpActions`** (`functions/index.js`) — **zero novo container Cloud Run** (preserva cota de CPU em `us-central1`).
   - Escrita client-side na coleção proibida (`allow write: if false` em `firestore.rules`); apenas Admin SDK (Cloud Functions) incrementa os contadores com `FieldValue.increment`.
   - `placeOnlineOrder` (`functions/online-orders.js`) incrementa automaticamente `ordersPlaced` (e `products.{productId}.orders` / `products.{productId}.qtyOrdered`) de forma não-bloqueante (`try/catch`), mantendo o funil íntegro mesmo se o cliente fechar a aba logo após confirmar o pedido.
2. **Escopo do Catálogo em `/dashboard/menu-analytics`:**
   - Considera **todos os produtos ativos com `showOnline === true`** da empresa, incluindo itens com `0` visualizações e `0` vendas no período, para expor produtos invisíveis/encalhados no quadrante **Pouco resultado** e na aba **Menos vendem**.
   - Se houver um produto vendido/visualizado no período que foi posteriormente desativado ou removido de `showOnline`, ele ainda aparece nos totais agregados do período e na tabela com badge indicativo (`Pausado` / `Fora do cardápio`).
3. **RBAC & Permissão de Acesso:**
   - Rota `/dashboard/menu-analytics` protegida por `PermissionGuard` com `permission={['dre', 'products']}` (libera automaticamente `platformAdmin`, `admin`, `gestor` e operadores com `dre` ou `products`).
   - `firestore.rules`:
     - Novo match `enterprises/{enterpriseId}/storefrontAnalyticsDaily/{dateId}`: `allow read: if erpHasPerm(enterpriseId, 'dre') || erpHasPerm(enterpriseId, 'products'); allow write: if false;`.
     - Atualização de leitura em `enterprises/{enterpriseId}/onlineOrders/{id}`: adicionar `|| erpHasPerm(enterpriseId, 'dre') || erpHasPerm(enterpriseId, 'products')` para permitir que o operador de `products` carregue a tela sem `permission-denied`.
4. **Hook SWR Dedicado (não acoplado a `payables`/`receivables`):**
   - `useMenuAnalyticsData(enterpriseId)` busca apenas `products`, `complementGroups`, `onlineOrders`, `storefrontAnalyticsDaily` (dos últimos 62 dias para suportar período atual + anterior de até 31 dias) e `onlineStoreSlug` (`getEnterprise`), com cache em memória por `enterpriseId` (TTL 2 min + refresh manual).
5. **Reaproveitamento das Primitivas da Fatia 1:**
   - `PeriodFilterBar` (presets `DASHBOARD_PERIOD_PRESETS`, default `30d`, `maxRangeDays={31}`, refresh manual).
   - `ScopeChip`, `ErpKpiCard`, `ActionableEmptyState`, `exportRowsToCsv` e `exportRowsToXlsx`.

---

## 3. Modelo de Dados — Telemetria Diária

### 3.1 Documento Firestore: `enterprises/{enterpriseId}/storefrontAnalyticsDaily/{YYYY-MM-DD}`

```ts
export type StorefrontProductDailyMetrics = {
  views: number;       // Aberturas da tela de detalhe do produto
  addToCart: number;   // Vezes que o produto foi adicionado à sacola
  qtyAdded: number;    // Quantidade total adicionada à sacola
  orders?: number;     // Pedidos online contendo o produto (incrementado em placeOnlineOrder)
};

export type StorefrontAnalyticsDailyDoc = {
  date: string; // 'YYYY-MM-DD' (America/Sao_Paulo)
  menuViews: number;
  uniqueSessions: number;
  productViews: number;
  addToCartCount: number;
  checkoutStarts: number;
  ordersPlaced: number;
  products: Record<string, StorefrontProductDailyMetrics>;
  updatedAt: string; // ISO
};
```

### 3.2 Contrato da Ação `erpActions` → `trackStorefrontEvents`

**Request (público — não exige `request.auth`):**
```ts
type TrackStorefrontEventInput =
  | { type: 'menu_view'; isNewSession?: boolean }
  | { type: 'product_view'; productId: string }
  | { type: 'add_to_cart'; productId: string; qty?: number }
  | { type: 'checkout_start' };

type TrackStorefrontEventsPayload = {
  action: 'trackStorefrontEvents';
  slug: string;
  events: TrackStorefrontEventInput[]; // máx 50 eventos por chamada
};
```

**Validação e Proteção Server-side (`functions/storefront-telemetry.js`):**
- Resolve `slug` via `publicStoreIndex/{slug}` → `enterpriseId`. Se não existir ou loja estiver desativada, retorna `{ ok: false, skipped: true }` silenciosamente (sem erro 500).
- Aceita somente whitelist de `type`: `menu_view`, `product_view`, `add_to_cart`, `checkout_start`.
- Limita `events` a no máximo `50` itens por chamada e `qty` entre `1` e `99`.
- Sanitiza `productId`: somente `[a-zA-Z0-9_-]{1,64}` (impede injeção em dot-notation no Firestore).
- Consolida os incrementos em memória antes de executar **1 único `set(..., { merge: true })`** com `FieldValue.increment(...)` no doc `enterprises/{enterpriseId}/storefrontAnalyticsDaily/{dateBr}`.

### 3.3 Coletor Client-side (`src/sections/public-store/public-telemetry.ts`)

- **Nunca bloqueia UI, nunca lança exceção, nunca mostra toast de erro.**
- **Deduplicação de sessão (`sessionStorage`):**
  - Chave `erp:sf:session:{slug}:{YYYY-MM-DD}`: marca `isNewSession: true` somente na 1ª visita do dia na sessão.
  - Evita duplicar `menu_view` em StrictMode / re-renders dentro da mesma navegação (debounce/ref por montagem) e `checkout_start` por sessão de checkout.
- **Batching leve:**
  - Enfileira eventos em memória e dispara flush automático após `3000ms` (ou ao atingir `10` eventos na fila) ou ao disparar `visibilitychange` (`hidden`) / `pagehide`.
  - Envia via `httpsCallable(FUNCTIONS, 'erpActions')` com `{ action: 'trackStorefrontEvents', slug, events }`.
- **Pontos de instrumentação na vitrine:**
  1. `PublicStorefrontView`: `trackMenuView(slug)` quando `store` carrega com sucesso.
  2. `PublicProductDetailView`: `trackProductView(slug, product.id)` quando `product` carrega (1× por `product.id` na montagem).
  3. `PublicProductDetailView` (em `handleAddToCart` quando é nova adição), `PublicCheckoutView` (upsell `cart.addLine`) e `PublicStorefrontView` (reordenar `cart.addLine`): `trackAddToCart(slug, product.id, qty)`.
  4. `PublicCheckoutView` (ao montar com `cart.lines.length > 0`) e `PublicStorefrontView` (ao abrir `PublicTableOrderDialog` com itens): `trackCheckoutStart(slug)`.
  5. `placeOnlineOrder` (backend `functions/online-orders.js`): incrementa `ordersPlaced` + `products.{productId}.orders` server-side de forma não-bloqueante.

---

## 4. Regras de Domínio Analítico (Puro e Testável — `vitest`)

### 4.1 Funil de Conversão (`src/sections/overview/erp/menu-analytics.ts`)

Consolida `storefrontAnalyticsDaily` do período atual e do período anterior + pedidos reais de `onlineOrders` do período (`status !== 'cancelled' && status !== 'rejected'`):

| Etapa | Fonte | Taxa exibida |
|---|---|---|
| 1. Visitas ao Cardápio | `sum(daily.menuViews)` | `100%` (base) |
| 2. Visualizaram Produto | `sum(daily.productViews)` | `productViews / menuViews` |
| 3. Adicionaram à Sacola | `sum(daily.addToCartCount)` | `addToCartCount / productViews` |
| 4. Iniciaram Checkout | `sum(daily.checkoutStarts)` | `checkoutStarts / addToCartCount` |
| 5. Pedidos Concluídos | `max(sum(daily.ordersPlaced), onlineOrdersValid.length)` | `ordersCompleted / menuViews` (Conversão Geral) e `ordersCompleted / checkoutStarts` (Fechamento) |

*Nota:* usar `onlineOrdersValid.length` como fonte principal de pedidos concluídos (e fallback para `ordersPlaced`) garante consistência com o faturamento de pedidos online mesmo para dias anteriores à ativação da telemetria. Quando `menuViews === 0`, todas as taxas ficam `null` (exibidas como `—` com aviso de "Telemetria recém-ativada / sem visitas no período").

### 4.2 Desempenho por Produto & Matriz Visualização × Conversão (`menu-analytics.ts`)

Para cada produto elegível (`active && showOnline === true` + qualquer produto que teve visualização/venda no período):
- `views`: `sum(daily.products[id].views)`
- `addToCart`: `sum(daily.products[id].addToCart)`
- `qtySold`: soma de `item.qty` em `onlineOrders` válidos do período
- `ordersCount`: quantidade de pedidos online distintos contendo o produto
- `revenue`: soma de `item.lineTotal` em `onlineOrders` válidos do período
- `addToCartRate`: `views > 0 ? (addToCart / views) * 100 : null`
- `conversionRate`: `views > 0 ? (ordersCount / views) * 100 : null` (limitada visualmente a exibição clara; se `ordersCount > views` em pedidos sem abertura de detalhe — ex.: reordenar/upsell — mostra valor real ou badge "Compra direta")

**Classificação em 4 quadrantes (ou 3 grupos alinhados à Fatia 1 + alerta de oportunidade):**
- **Campeão (`champion`):** top produtos em receita/pedidos com conversão ≥ mediana dos produtos com vendas (ou top 20% receita quando ainda não há views).
- **Oportunidade (`high_views_low_conversion`):** `views >= medianViews` (e `views >= 5`) mas `conversionRate < medianConversion` (ou `ordersCount === 0`) — *“Muita visualização, pouca conversão: revise foto, preço ou descrição”*.
- **Promissor (`promising`):** boa conversão (`conversionRate >= medianConversion` ou vendeu bem proporcionalmente) mas `views < medianViews` — *“Converte bem, dê mais destaque no cardápio”*.
- **Pouco resultado (`low_result`):** baixa visualização e baixa/zero venda (inclui itens com `0` cliques e `0` vendas no período).

**Rankings derivados:**
- **Mais vendem:** ordenado por `qtySold DESC, revenue DESC` (Top 10).
- **Menos vendem:** produtos ativos com `showOnline === true` ordenados por `qtySold ASC, views ASC` (Top 10 — destacando encalhados com `0` vendas).

### 4.3 Análise de Adicionais / Complementos (`complement-analytics.ts`)

Calculado diretamente a partir de `onlineOrders` válidos no período + `complementGroups`:
- **KPIs de Adicionais:**
  - `ordersWithComplements` e **Taxa de Adesão (%)**: `ordersWithComplements / totalOnlineOrders * 100`.
  - **Receita de Adicionais (R$):** soma de `comp.unitPrice * comp.qty * item.qty`.
  - **Participação na Receita Online (%):** `complementsRevenue / onlineOrdersSubtotal * 100`.
  - **Ticket Médio COM adicionais vs. SEM adicionais** (+ ganho médio em R$ e %).
- **Ranking por Grupo de Complementos** (`groupId`, `groupName`, `timesSelected`, `totalQty`, `revenue`, `sharePercent`).
- **Ranking por Opção de Adicional** (`groupId`, `groupName`, `optionId`, `optionName`, `timesSelected`, `totalQty`, `revenue`, `avgUnitPrice`, `activeInCatalog`).

---

## 5. Layout e UX de `/dashboard/menu-analytics`

Seguindo exatamente o padrão visual Minimals v6 da Fatia 1 (`DashboardContent` + `CustomBreadcrumbs` + `PeriodFilterBar` + `ScopeChip` + `ActionableEmptyState`):

1. **Header:**
   - Breadcrumb: `Dashboard > Cardápio Digital`
   - Título: `Cardápio: Visualização × Conversão`
   - Subtítulo com link rápido para abrir a vitrine (`/p/:slug`) quando `onlineStoreSlug` estiver configurado.
   - `PeriodFilterBar` (`DASHBOARD_PERIOD_PRESETS`, default `30d`, `maxRangeDays={31}`, refresh manual + `lastUpdatedAt`).
2. **Faixa de 5 KPIs (`Grid` responsivo):**
   - **Visitas ao Cardápio** (`menuViews` + sessões únicas + variação vs. período anterior) — escopo `Cardápio Digital`
   - **Visualizações de Itens** (`productViews` + média de itens/visita + variação) — escopo `Cardápio Digital`
   - **Conversão Geral** (`ordersCompleted / menuViews` em % + variação pp) — escopo `Cardápio Digital`
   - **Receita Online** (total de `onlineOrders` válidos + pedidos + variação) — escopo `Cardápio Digital`
   - **Receita de Adicionais** (`complementsRevenue` + taxa de adesão `% dos pedidos` + variação) — escopo `Adicionais`
3. **Bloco 1 — Funil do Cardápio Digital + Evolução Diária (Grid `md={5}` + `md={7}`):**
   - **Esquerda (`MenuFunnelCard`):** 5 barras progressivas horizontais (`Visitas → Viram Item → Sacola → Checkout → Pedido Concluído`) com contagem, taxa etapa-a-etapa e destaque visual automático do **maior gargalo de abandono** com dica acionável.
   - **Direita (`MenuTrafficTrendChart`):** gráfico ApexCharts de linha/área diária comparando `Visitas` × `Visualizações de Item` × `Pedidos` ao longo do período selecionado.
4. **Bloco 2 — Resumo de Quadrantes + Ranking Mais / Menos Vendem (Grid `md={12}` ou `md={5}` + `md={7}`):**
   - 4 chips/cards clicáveis de resumo (`Campeões`, `Alta Visita / Baixa Conversão`, `Promissores`, `Pouco Resultado`) que filtram diretamente a tabela principal abaixo!
   - Card **Mais vendem × Menos vendem** com `<Tabs>` alternando `Mais vendem (Top 10)` e `Menos vendem / Sem saída (Top 10)` com link direto para editar o produto em `/dashboard/products/:id/edit`.
5. **Bloco 3 — Tabela Completa de Visualização × Conversão por Produto (`MenuProductConversionTableCard`):**
   - Busca por nome/SKU, filtro por categoria, filtro por quadrante (`Todos`, `Campeões`, `Oportunidade`, `Promissores`, `Pouco resultado`), ordenação clicável em todas as colunas numéricas, paginação (`10 / 25 / 50`), botões **Exportar CSV** e **Exportar Excel (.xlsx)**, e ação rápida "Editar produto".
   - Colunas: Produto (+ categoria + status se pausado), Quadrante (badge), Visitas no Item, Add à Sacola (+ taxa %), Pedidos / Qtd Vendida, Conversão (%), Receita (R$).
6. **Bloco 4 — Desempenho de Adicionais / Complementos (`MenuComplementsCard`):**
   - Faixa comparativa: **Ticket Médio COM adicionais** vs. **SEM adicionais** (com delta `+R$ X,XX / +Y%`), **Taxa de Adesão (%)** e **Receita de Adicionais**.
   - Tabs: **Por Opção de Adicional** (ranking paginado/exportável CSV+XLSX) e **Por Grupo de Complementos** (com barra de participação na receita de adicionais).
   - `ActionableEmptyState` quando a loja ainda não tem grupos de complementos cadastrados (CTA para `/dashboard/products`).
7. **Banner Informativo de Telemetria Recente (quando `menuViews === 0` mas já há `onlineOrders > 0`):**
   - Explica de forma transparente que a telemetria de visualizações começou a coletar agora e que os dados de **Pedidos**, **Mais/Menos Vendem** e **Adicionais** já refletem todo o histórico do período!

---

## 6. Navegação, Rotas & i18n

- `src/routes/paths.ts`: `paths.dashboard.general.menuAnalytics = '/dashboard/menu-analytics'`.
- `src/routes/sections/dashboard.tsx`: lazy page `src/pages/dashboard/menu-analytics.tsx` com `<PermissionGuard permission={['dre', 'products']}>`.
- `src/layouts/config-nav-dashboard.tsx`: item no grupo `Visão Geral` (`overviewItems`) abaixo de `Vendas & Financeiro`, visível quando `perms.has('dre') || perms.has('products') || isAdminOrGestor`, título `Cardápio Digital` (`nav.menuAnalytics`).
- `src/locales/langs/{pt,en,es}/common.json`: chaves em `nav.menuAnalytics` e `menuAnalytics.*`.

---

## 7. Critérios de Aceite

1. Vitrine `/p/:slug/*` dispara `menu_view`, `product_view`, `add_to_cart` e `checkout_start` em batch para `erpActions` (`trackStorefrontEvents`) sem impactar latência da UI nem lançar erros quando offline/indisponível.
2. `placeOnlineOrder` incrementa `ordersPlaced` e `products.{id}.orders` no documento diário `America/Sao_Paulo` de forma não-bloqueante.
3. `firestore.rules` protege `storefrontAnalyticsDaily` (`allow read` para `dre`/`products`; `allow write: if false`) e garante leitura de `onlineOrders` para `dre`/`products`.
4. Domínio puro (`menu-analytics.ts`, `complement-analytics.ts`, `public-telemetry.ts`, `functions/storefront-telemetry.js`) 100% coberto por testes unitários (`vitest` / `node --test`).
5. `/dashboard/menu-analytics` exibe funil, evolução diária, 4 quadrantes clicáveis, Mais/Menos vendem (incluindo itens `showOnline=true` com 0 vendas), tabela paginada/filtrável com CSV/XLSX e análise de Adicionais/Complementos.
6. Gate final 100% verde: `vitest run`, `eslint --max-warnings=0`, `tsc --noEmit`, `node --check functions/index.js functions/online-orders.js functions/storefront-telemetry.js` e `yarn check:amplify --skip-build`.
