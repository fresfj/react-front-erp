# Design Spec — Dashboards ERP (Fatia 1): Visão Geral (`/dashboard`), Vendas & Financeiro (`/dashboard/sales-finance`) e Fundações Analíticas

**Data:** 2026-12-23  
**Escopo:** Evolução de `/dashboard` e `/dashboard/sales-finance`, padronização do `PeriodFilterBar`, taxonomia de 4 canais derivados, captura de UTM na vitrine/checkout, tabela paginada/exportável de produtos (CSV/XLSX) e primitivas compartilhadas para as próximas fatias.  
**Metodologia:** Superpowers SDD (Fatia 1 de 3).

---

## 1. Contexto e Decomposição SDD (Visão das 3 Fatias)

A evolução completa dos relatórios de decisão do ERP envolve 3 subsistemas com mudanças de dados distintas, decompostos em 3 ciclos SDD independentes para evitar monolitos e manter risco controlado:

| Fatia | Escopo | Rotas / Superfícies | Status |
|---|---|---|---|
| **Fatia 1 (esta spec)** | Fundações analíticas, filtro de período (31d), 4 canais derivados, captura UTM, saúde operacional e evolução de Vendas/Financeiro | `/dashboard`, `/dashboard/sales-finance`, `/p/:slug/*` (captura UTM), `functions/online-orders.js` | **Em especificação** |
| **Fatia 2 (próxima)** | Telemetria leve da vitrine (visitantes, impressões, cliques, add-to-cart, checkout) + módulo de Cardápio (Funil, CTR, Adicionais) | `/dashboard/menu-analytics`, `/p/:slug/*` (eventos) | Planejada |
| **Fatia 3 (seguinte)** | Cadastro de Fichas Técnicas (BOM) em produtos acabados + auditoria e grade diária de consumo de insumos com projeção de ruptura | `/dashboard/products` (ficha técnica), `/dashboard/production` | Planejada |

### Problemas Resolvidos na Fatia 1
1. **Ambiguidade de recorte:** faturamento total (PDV + Mesa + Digital + Gestor) não deixava explícito o escopo em cada card/gráfico, causando confusão com o faturamento somente digital.
2. **Quebra incompleta de canais:** `/dashboard` somava apenas `PDV + Online` (omitindo `Mesas`), e não diferenciava pedidos do **Cardápio Digital** vs. **Gestor / WhatsApp**.
3. **Sem diagnóstico imediato de saúde:** `/dashboard` não respondia em 5 segundos *"A operação está saudável? O que exige ação agora?"* com severidade e CTAs priorizados.
4. **Comparação temporal e granularidade limitadas:** faltava linha tracejada do período anterior, seletor `Dia / Semana / Mês` e presets `Ontem`, `Este mês` e `Mês passado` com padrão `30d` e trava de 31 dias nos dashboards.
5. **Origem/UTM ausente e sem orientação:** pedidos digitais não capturavam `utm_source / utm_medium / utm_campaign`, nem orientavam o lojista quando `UTM = 0`.
6. **Tabela de produtos limitada:** o ranking atual exibe apenas 8 linhas fixas, sem classificação (`Campeões / Promissores / Pouco resultado`), sem paginação/ordenação/busca e sem exportação CSV/XLSX.
7. **Estados vazios passivos:** gráficos e tabelas exibiam `—` ou texto genérico sem causa nem CTA.

---

## 2. Decisões Travadas (Locked Decisions)

1. **Taxonomia de 4 canais derivados (sem alterar `sales.channel` nem o Fechamento Cego do Caixa):**
   - `pos` → **PDV / Loja Física** (`sale.channel === 'pos'` ou fallback quando não há `onlineOrderId`/`tableId`)
   - `table` → **Mesas / Salão** (`sale.channel === 'table'` ou `Boolean(sale.tableId || sale.tableSessionId)`)
   - `order_manager` → **Gestor / WhatsApp** (`sale.channel === 'online'` com `orderSource` em `['whatsapp', 'waiter', 'order_manager']`, resolvido via `sale.orderSource` ou lookup em `onlineOrders[sale.onlineOrderId]`)
   - `online_catalog` → **Cardápio Digital** (demais vendas `sale.channel === 'online'`, incluindo dados legados sem `orderSource`)
2. **Filtro de Período (`PeriodFilterBar`):**
   - Novos presets suportados: `'today' | 'yesterday' | '7d' | '30d' | 'this_month' | 'last_month' | '90d' | 'all' | 'custom'`.
   - Dashboards (`/dashboard`, `/dashboard/sales-finance`, e futuras Fatias 2 e 3): padrão **`'30d'`**, presets visíveis `['today', 'yesterday', '7d', '30d', 'this_month', 'last_month', 'custom']`, limite máximo de **`31 dias`** no seletor customizado (`maxRangeDays = 31`).
   - DRE (`/dashboard/cash/dre`) e demais telas financeiras existentes: preservam `'90d'` e `'all'` sem quebra retroativa.
3. **Captura de UTM + KPI de Descontos & Cupons (sem CRUD de cupons nesta fatia):**
   - Captura real de `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` e `referrer` na entrada da vitrine pública (`/p/:slug/*`), persistida em `onlineOrders` via `placeOnlineOrder` e propagada para `sales` via `acceptOnlineOrder`.
   - Zero novas Cloud Functions (reutiliza `placeOnlineOrder` e `acceptOnlineOrder` existentes em `functions/online-orders.js`) e zero mudanças em `firestore.rules`.
   - Campos opcionais `couponCode?: string` e `couponDiscount?: number` tipados em `Sale` e `OnlineOrder`; o KPI **Descontos & Cupons** soma `couponDiscount + discountAmount`, explicando no subtítulo o escopo real sem criar CRUD de cupons nesta fatia (YAGNI).
4. **Arquitetura Modular + Cache de Sessão:**
   - Regras de negócio analíticas extraídas em módulos puros testáveis (`vitest`) sob `src/sections/overview/erp/`.
   - Componentes visuais compartilhados (`ScopeChip`, `ActionableEmptyState`, `SystemHealthCard`, `PeriodComparisonChart`, `ProductSalesTableCard`) em `src/sections/overview/erp/components/`.
   - Hook `useErpDashboardData` com cache em memória por `enterpriseId` (TTL de 2 minutos + botão explícito *Atualizar*) evitando refetches redundantes ao navegar entre `/dashboard` e `/dashboard/sales-finance`.
5. **Exportação CSV e XLSX:**
   - Utiliza `xlsx` (`^0.18.5`, já presente em `package.json`) para exportar `.xlsx` e gerador nativo UTF-8 BOM para `.csv`.

---

## 3. Modelo de Dados e Contratos TypeScript

### 3.1 Extensões Retrocompatíveis em Firestore (`onlineOrders` e `sales`)

```ts
// src/api/firestore/online-orders.ts e src/api/firestore/sales.ts
export type OrderUtmAttribution = {
  source?: string;   // utm_source (ex.: instagram, whatsapp, google)
  medium?: string;   // utm_medium (ex.: bio, stories, cpc, qr)
  campaign?: string; // utm_campaign (ex.: acai_verao)
  content?: string;  // utm_content
  term?: string;     // utm_term
  referrer?: string; // hostname/origin de referência (opcional)
};
```

- **`enterprises/{enterpriseId}/onlineOrders/{orderId}`** (campos novos opcionais):
  - `utm?: OrderUtmAttribution`
  - `couponCode?: string`
  - `couponDiscount?: number`
- **`enterprises/{enterpriseId}/sales/{saleId}`** (campos novos opcionais):
  - `orderSource?: 'online_catalog' | 'table_qr' | 'waiter' | 'whatsapp' | 'order_manager'`
  - `utm?: OrderUtmAttribution`
  - `couponCode?: string`
  - `couponDiscount?: number`

### 3.2 Sanitização Server-Side (`functions/online-orders.js`)
- Helper `sanitizeUtm(raw)` em `functions/online-orders.js`:
  - Aceita objeto opcional; para cada chave permitida (`source`, `medium`, `campaign`, `content`, `term`, `referrer`), converte para string, remove caracteres de controle, faz `trim()`, converte para minúsculas (exceto `referrer` que mantém apenas hostname/origem sanitizada) e limita a **120 caracteres**.
  - Retorna `null` se nenhum campo válido permanecer (não polui o documento com objeto vazio).
- **`placeOnlineOrder`:** lê `request.data?.utm`, aplica `sanitizeUtm` e grava `utm` em `onlineOrders` se presente.
- **`acceptOnlineOrder`:** ao criar o documento em `sales`, propaga:
  - `orderSource: order.orderSource || 'online_catalog'`
  - `utm: order.utm || undefined` (omitido se ausente)
  - `couponCode: order.couponCode || undefined`
  - `couponDiscount: Number(order.couponDiscount || 0) || undefined`

### 3.3 Captura Client-Side na Vitrine (`src/sections/public-store/public-utm.ts`)
- Chave em `sessionStorage`: `onlineStore:utm:v1:${slug}`.
- Ao montar `PublicStorefrontProvider` (ou na entrada de `/p/:slug/*`), lê `window.location.search`:
  - Se houver qualquer parâmetro `utm_source | utm_medium | utm_campaign | utm_content | utm_term`, salva o objeto sanitizado no `sessionStorage` (sobrescreve apenas quando chegam novos parâmetros UTM na URL; se a navegação interna continuar sem query params, preserva o UTM capturado na sessão).
  - Se não houver `utm_*` e o `sessionStorage` estiver vazio, registra apenas `referrer` quando `document.referrer` pertencer a domínio externo.
- `PublicCheckoutView` (e `PublicStorefrontView` no pedido de mesa via QR) lê `readStoredUtm(slug)` e envia no payload `utm` de `placeOnlineOrderCf`.

---

## 4. Camada Analítica Pura (`src/sections/overview/erp/`)

Cada módulo abaixo é **puro** (sem React, sem Firestore) e coberto por testes unitários em `src/sections/overview/erp/__tests__/`.

### 4.1 `channel-analytics.ts` — Quebra em 4 Canais Derivados
```ts
export type DerivedSaleChannel = 'pos' | 'table' | 'online_catalog' | 'order_manager';

export type ChannelMetricBucket = {
  channel: DerivedSaleChannel;
  revenue: number;
  cogs: number;
  grossProfit: number;
  marginPercent: number | null;
  ordersCount: number;
  itemsCount: number;
  avgTicket: number;
  revenueSharePercent: number;
  ordersSharePercent: number;
};

export type ChannelBreakdown4Way = {
  byChannel: Record<DerivedSaleChannel, ChannelMetricBucket>;
  ordered: ChannelMetricBucket[]; // ordem fixa: pos, table, online_catalog, order_manager
  totalRevenue: number;
  totalCogs: number;
  totalGrossProfit: number;
  totalMarginPercent: number | null;
  totalOrders: number;
  totalItems: number;
  avgTicket: number;
  totalDiscountAndCoupons: number;
  dailySeries: Array<{
    date: string;
    posRevenue: number;
    tableRevenue: number;
    onlineCatalogRevenue: number;
    orderManagerRevenue: number;
    posCount: number;
    tableCount: number;
    onlineCatalogCount: number;
    orderManagerCount: number;
  }>;
};
```
- Assinatura: `computeChannelBreakdown4Way({ sales, onlineOrders, bounds }): ChannelBreakdown4Way`.
- Considera apenas vendas `status === 'completed'` dentro de `bounds`.
- `totalDiscountAndCoupons` soma `(sale.couponDiscount ?? 0) + (sale.discountAmount ?? 0)`.

### 4.2 `period-comparison.ts` — Evolução com Período Anterior + Dia/Semana/Mês
```ts
export type TimeGranularity = 'day' | 'week' | 'month';

export type PeriodComparisonSeries = {
  granularity: TimeGranularity;
  labels: string[];            // rótulos no eixo X (ex.: "12/12", "Sem 50", "Dez/26")
  currentRevenue: number[];
  previousRevenue: number[];   // alinhado por índice relativo (dia 1..N do período anterior)
  currentOrders: number[];
  previousOrders: number[];
  currentTotalRevenue: number;
  previousTotalRevenue: number;
  revenueDeltaPercent: number;
  currentTotalOrders: number;
  previousTotalOrders: number;
  ordersDeltaPercent: number;
};
```
- Preenche dias vazios com `0` dentro de `bounds` (para que picos isolados e dias zerados apareçam corretamente no gráfico de linha, sem "colar" datas distantes).
- Se `bounds` tiver ≤ 7 dias e o usuário escolher `month`, exibe o único bucket do mês sem erro; padrão inicial é `'day'`.

### 4.3 `product-sales-analytics.ts` — Classificação ABC (Campeões / Promissores / Pouco Resultado)
```ts
export type ProductPerformanceGroup = 'champion' | 'promising' | 'low_result';

export type ProductSalesPerformanceRow = {
  productId: string;
  productName: string;
  productSku: string;
  unit: string;
  menuPrice: number | null; // salePrice atual em `products` (fallback: preço médio praticado)
  qtySold: number;
  revenue: number;
  revenueSharePercent: number;
  cumulativeSharePercent: number;
  cost: number;
  grossProfit: number;
  marginPercent: number;
  ordersCount: number;
  group: ProductPerformanceGroup;
};
```
- **Regra de classificação (determinística e reaproveitável na Fatia 2):**
  - Ordena produtos vendidos no período por `revenue` decrescente.
  - Calcula participação acumulada (`cumulativeSharePercent`) antes de somar o item atual (`prevCumulative`):
    - **`champion` (Campeões):** `prevCumulative < 50` (garante ao menos o líder #1 como Campeão quando houver vendas).
    - **`promising` (Promissores):** `prevCumulative >= 50 && prevCumulative < 85`.
    - **`low_result` (Pouco resultado):** `prevCumulative >= 85` (ou `revenue === 0`).
  - Retorna também o resumo agregado por grupo (`count`, `revenue`, `sharePercent`) para legenda/donut.

### 4.4 `utm-analytics.ts` — Origem / Meio / Campanha
```ts
export type UtmGroupRow = {
  key: string;
  source: string;   // ex.: 'instagram' ou '(direto)'
  medium: string;   // ex.: 'bio' ou '(nenhum)'
  campaign: string; // ex.: 'verao_2026' ou '(sem campanha)'
  ordersCount: number;
  revenue: number;
  avgTicket: number;
};

export type UtmAttributionSummary = {
  totalDigitalOrders: number;  // onlineOrders válidas (não rejeitadas/canceladas) no período
  ordersWithUtm: number;       // quantos possuem ao menos utm.source ou utm.campaign
  ordersWithoutUtm: number;
  utmCoveragePercent: number;
  rows: UtmGroupRow[];         // ordenado por revenue desc
};
```
- Quando `totalDigitalOrders > 0 && ordersWithUtm === 0`, aciona alerta de rastreamento ausente (tanto no card de UTM em `/dashboard/sales-finance` quanto no diagnóstico de saúde em `/dashboard`).

### 4.5 `health-diagnostics.ts` — Semáforo de Saúde & "O que fazer agora"
```ts
export type HealthSeverity = 'critical' | 'warning' | 'info';
export type OverallHealthStatus = 'healthy' | 'attention' | 'critical';

export type HealthActionItem = {
  id: string;
  severity: HealthSeverity;
  titleKey: string;
  descriptionKey: string;
  params?: Record<string, string | number>;
  count?: number;
  ctaLabelKey: string;
  ctaHref: string;
};

export type SystemHealthReport = {
  status: OverallHealthStatus;
  summaryKey: string;
  criticalCount: number;
  warningCount: number;
  actions: HealthActionItem[]; // ordenado: critical → warning → info
};
```
- **Regras avaliadas na Fatia 1:**
  1. `cash_closed` (`critical`): nenhuma `cashSession` com `status === 'open'` → CTA `/dashboard/cash` (*Abrir caixa*).
  2. `stuck_online_orders` (`critical`): pedidos online com `status === 'pending'` criados há mais de **15 minutos** → CTA `/dashboard/pos/online-orders` (*Atender fila online*).
  3. `low_stock_products` (`warning`, ou `critical` se algum produto estiver com saldo `0`): `alerts.lowStock.length > 0` → CTA `/dashboard/batches/create` (*Repor estoque*).
  4. `expiring_batches` (`warning`, ou `critical` se algum lote estiver vencido `daysUntilExpiry <= 0`): `alerts.expiringBatches.length > 0` → CTA `/dashboard/batches/list` (*Revisar lotes FIFO*).
  5. `overdue_obligations` (`warning`): `payablesOverdue > 0` ou `receivablesOverdue > 0` → CTA `/dashboard/cash/payables` (*Ver vencidos*).
  6. `missing_utm` (`warning`): `utmSummary.totalDigitalOrders > 0 && utmSummary.ordersWithUtm === 0` → CTA `/dashboard/sales-finance#utm-origin` (*Configurar links UTM*).
  - *Extensibilidade:* interface preparada para receber `incompleteRecipesCount?: number` na Fatia 3 sem refatorar o componente `SystemHealthCard`.

### 4.6 `export-report.ts` — Exportação CSV e XLSX
- `exportRowsToCsv(filename, columns, rows)`: gera CSV com BOM `\uFEFF`, separador `;` (compatível com Excel PT-BR) e escape de aspas/quebras de linha.
- `exportRowsToXlsx(filename, sheetName, columns, rows)`: usa `XLSX.utils.json_to_sheet` + `XLSX.utils.book_new` + `XLSX.writeFile` (`xlsx` já instalado).

### 4.7 `use-erp-dashboard-data.ts` — Cache em Memória por `enterpriseId`
- Armazena `{ data, fetchedAt }` em um `Map<string, CacheEntry>` no módulo, com TTL de **120 segundos**.
- Carrega em paralelo (`Promise.all`) apenas as coleções necessárias (`sales`, `products`, `payables`, `receivables`, `customers`, `batches`, `cashSessions`, `processingOrders`, `onlineOrders`, e `onlineStoreSlug` via `getEnterprise(enterpriseId)` de `src/api/firestore/platform.ts` para montar o link de exemplo com UTM).
- Expõe `{ data, loading, refreshing, lastUpdatedAt, refresh }` — navegação entre `/dashboard` e `/dashboard/sales-finance` renderiza instantaneamente sem refetch redundante, enquanto o botão *Atualizar* força reload fresco.

---

## 5. Evolução do `PeriodFilterBar` (`src/components/period-filter/`)

- **`types.ts`:**
  ```ts
  export type DateFilterPreset =
    | 'today'
    | 'yesterday'
    | '7d'
    | '30d'
    | 'this_month'
    | 'last_month'
    | '90d'
    | 'all'
    | 'custom';
  ```
- **`resolve-period-bounds.ts`:**
  - `yesterday`: ontem `00:00:00` até `23:59:59.999`.
  - `this_month`: 1º dia do mês corrente até hoje `23:59:59.999`.
  - `last_month`: 1º dia do mês anterior até último dia do mês anterior `23:59:59.999`.
  - `custom` com `maxRangeDays?: number`: função auxiliar `isRangeExceedingMaxDays(start, end, maxDays)` retorna `true` se `end.startOf('day').diff(start.startOf('day'), 'day') + 1 > maxDays`. Quando `maxRangeDays` for passado (ex.: `31`), o date picker exibe alerta inline impedindo aplicar intervalo > 31 dias.
- **`PeriodFilterBar` props:**
  - `presets?: Exclude<DateFilterPreset, 'custom'>[]` (default atual preservado para telas legadas/DRE; constante exportada `DASHBOARD_PERIOD_PRESETS = ['today', 'yesterday', '7d', '30d', 'this_month', 'last_month']`).
  - `maxRangeDays?: number`
  - `onRefresh?: () => void`, `refreshing?: boolean`, `lastUpdatedAt?: string | null` (botão discreto de atualização manual + horário da última leitura).

---

## 6. Design das Telas e Primitivas Visuais

### 6.1 Primitivas Reutilizáveis (`src/sections/overview/erp/components/`)
1. **`ScopeChip`** (`scope-chip.tsx`):
   - Variantes semânticas:
     - `all_channels` → `"Todas as plataformas"` (chip azul suave / `info`)
     - `digital_only` → `"Só cardápio digital"` (chip primário suave / `primary`)
     - `financial_accrual` → `"Competência financeira"` (chip neutro / `default`)
   - Exibido de forma consistente no cabeçalho/subtítulo de todos os KPIs, gráficos e tabelas.
2. **`ActionableEmptyState`** (`actionable-empty-state.tsx`):
   - Recebe `icon`, `title`, `description`, `severity?: 'info' | 'warning' | 'error'`, `actionLabel`, `actionHref` ou `onAction`.
   - Nunca renderiza apenas `—` sem explicação.
3. **`SystemHealthCard`** (`system-health-card.tsx`):
   - Card de topo em `/dashboard` com borda/badge semântico (`success` verde, `warning` âmbar, `error` vermelho).
   - Lado esquerdo: semáforo + resumo em 1 linha (*"Operação saudável"*, *"X pontos exigem atenção"* ou *"X alertas críticos agora"*).
   - Lado direito / lista **"O que fazer agora"**: até 4 itens ordenados por severidade, cada um com badge de contagem e botão CTA direto (`RouterLink`).
4. **`PeriodComparisonChart`** (`period-comparison-chart.tsx`):
   - Card com `CardHeader` + `ScopeChip` + controles de granularidade (`Dia` | `Semana` | `Mês`) e métrica (`Receita (R$)` | `Pedidos (Qtd)`).
   - Gráfico ApexCharts (`type="line"`) com 2 séries:
     - Série 1: **Período atual** (linha sólida `dashArray: 0`, espessura 3, cor primária)
     - Série 2: **Período anterior** (linha tracejada `dashArray: 5`, espessura 2, cor neutra/info)
   - Legenda com totais de ambos os períodos e badge de variação percentual (`+X%` / `-X%`).
5. **`ProductSalesTableCard`** (`product-sales-table-card.tsx`):
   - Toolbar integrada: busca por nome/SKU, filtro por grupo (`Todos`, `Campeões`, `Promissores`, `Pouco resultado`) e menu/botões **Exportar CSV** e **Exportar XLSX**.
   - Tabela com `TableHeadCustom` (ordenação clicável por `Produto`, `Preço`, `Unidades`, `Faturamento`, `% Vendas`, `Margem`) e `TablePaginationCustom` (`5 / 10 / 25`).
   - Badges semânticos de grupo: `Campeão` (`success`), `Promissor` (`info`), `Pouco resultado` (`warning`).
   - Estado vazio acionável quando sem vendas no período.

### 6.2 Layout de `/dashboard` (`overview-app-view.tsx`)
Ordem visual desenhada para resposta executiva em **5 segundos**:
1. **`PeriodFilterBar`** (padrão `'30d'`, `DASHBOARD_PERIOD_PRESETS`, `maxRangeDays={31}`, botão *Atualizar*).
2. **Faixa Executiva:** `AppWelcome` (saudação + atalhos rápidos) + card `Resumo de Hoje & Prévia do Mês`.
3. **`SystemHealthCard` ("Saúde do Sistema & O que fazer agora"):** destaque imediato com semáforo + CTAs priorizados.
4. **5 KPIs de Topo** (grid responsivo, todos com variação vs. período anterior e `ScopeChip`):
   - **Faturamento Total** (`Todas as plataformas` — subtítulo com resumo PDV / Mesa / Digital / Gestor)
   - **Pedidos** (`Todas as plataformas`)
   - **Ticket Médio** (`Todas as plataformas`)
   - **Itens Vendidos** (`Todas as plataformas`)
   - **Taxa de Aceite Online** (`Só cardápio digital` — subtítulo com pedidos aceitos/total; preparado para linkar ao funil de conversão na Fatia 2)
5. **Fluxo Financeiro (lg=8) + Canais de Venda — 4 Canais (lg=4):**
   - `BankingBalanceStatistics` com `ScopeChip` (`Competência financeira`).
   - Card **Canais de Venda** com donut + lista explícita dos 4 canais mostrando faturamento, pedidos e share (%).
6. **Top 5 Produtos (lg=6) + Top 5 Clientes Identificados (lg=6):**
   - Top 5 Produtos exibe badge de grupo (`Campeão` / `Promissor` / `Pouco resultado`) + link para tabela completa em `/dashboard/sales-finance#products-sales`.
7. **Vendas Recentes (lg=8) + Resumo Rápido de Estoque & Fiado (lg=4):**
   - Badges de canal atualizados para os 4 canais (`PDV`, `Mesa`, `Digital`, `Gestor/WhatsApp`).

*Nota RBAC:* Operadores sem permissão `dre` continuam roteados para `OverviewSellerView` em `src/pages/dashboard/index.tsx` sem alteração.

### 6.3 Layout de `/dashboard/sales-finance` (`overview-sales-finance-view.tsx`)
1. **`CustomBreadcrumbs` + `PeriodFilterBar`** (padrão `'30d'`, `DASHBOARD_PERIOD_PRESETS`, `maxRangeDays={31}`, botão *Atualizar*).
2. **Faixa 1 — Raio-X Rápido:** Vendas Hoje, Acumulado no Mês, Prévia do Mês e Fiscal (NFC-e) (preservada).
3. **Faixa 2 — 6 KPIs Principais de Vendas & Margem** (2 linhas de 3 cards `xs={12} sm={6} md={4}` para leitura folgada de valores monetários, todos com variação vs. período anterior e `ScopeChip: Todas as plataformas`):
   - **Faturamento (Receita Líquida)**
   - **Pedidos**
   - **Ticket Médio**
   - **Descontos & Cupons** (soma `couponDiscount + discountAmount`; subtítulo explícito)
   - **CMV Estimado**
   - **Margem Bruta** (valor em % + lucro bruto em R$)
4. **Faixa 3 — Evolução de Vendas (`PeriodComparisonChart`):**
   - Largura total (`xs=12`), linha sólida atual × linha tracejada período anterior, seletor **Dia / Semana / Mês**, toggle `Receita (R$)` / `Pedidos (Qtd)`.
5. **Faixa 4 — Quebra por 4 Canais (Obrigatória):**
   - Gráfico comparativo dos 4 canais (`lg=7`, Receita R$ ou Pedidos Qtd) + Tabela **Margem & Share por Canal** (`lg=5`: Canal, Pedidos, Receita, Ticket Médio, CMV, Margem %).
6. **Faixa 5 — Origem / UTM & Campanhas (`#utm-origin`, `ScopeChip: Só cardápio digital`):**
   - Cabeçalho exibe: *"X pedidos com UTM de Y pedidos digitais (Z%)"*.
   - Com dados: tabela paginada `Origem`, `Meio`, `Campanha`, `Pedidos`, `Receita`, `Ticket Médio` + exportação CSV/XLSX.
   - Quando `ordersWithUtm === 0`: `ActionableEmptyState` (`warning`) explicando como taguear links de Instagram/WhatsApp/anúncios + botão **"Copiar link da loja com UTM de exemplo"** (`https://<host>/p/<slug>?utm_source=instagram&utm_medium=bio&utm_campaign=cardapio`, ou CTA para configurar a loja online caso ainda não haja `slug`).
7. **Faixa 6 — Tabela de Vendas por Produto (`#products-sales`, `ProductSalesTableCard`):**
   - Largura total (`xs=12`) com busca, filtro de grupo (`Campeões / Promissores / Pouco resultado`), ordenação, paginação e exportação CSV/XLSX.
8. **Faixa 7 — Blocos Financeiros & Operacionais Preservados (com `ScopeChip` e `ActionableEmptyState`):**
   - Lucro Líquido + Despesas Operacionais + Peso da Folha + CMV teórico × real.
   - Raio-X Financeiro Diário + Formas de Pagamento + Despesas por Categoria.
   - Contas a Pagar & Receber + Funil Operacional de Pedidos Online (`Só cardápio digital`).
   - Clientes Identificados + Card Notas Fiscais (NFC-e).

---

## 7. Internacionalização (i18n), Acessibilidade e Segurança

- **i18n:** Todas as novas labels, títulos, subtítulos de escopo, estados vazios, badges de grupo, canais e ações de saúde adicionadas em `src/locales/langs/pt/common.json` (padrão), `en/common.json` e `es/common.json` sob namespace `dashboardAnalytics.*` e `periodFilter.*`.
- **Acessibilidade & Contraste:** cores semânticas usando tokens do tema MUI (`theme.vars.palette.{success,info,warning,error}`) com suporte a light e dark mode (`stylesMode.dark`), labels textuais acompanhando cores no semáforo (nunca depender apenas de cor).
- **Carregamento:** `ErpDashboardSkeleton` preservado; sem `CircularProgress` de página inteira.
- **Segurança & RBAC:**
  - `/dashboard/sales-finance` continua protegido por `<PermissionGuard permission="dre">`.
  - `/dashboard` respeita `dre` vs `pos` (`OverviewSellerView`).
  - Nenhuma alteração em `firestore.rules` (leituras continuam nas coleções existentes protegidas por `sameEnterprise` + `hasPerm`).
  - `utm` sanitizado no backend (`functions/online-orders.js`) contra payloads gigantes ou strings inválidas.

---

## 8. Critérios de Aceite (Gherkin)

1. **Filtro de período padronizado (30d + limite 31d):**
   - *Dado* que o usuário abre `/dashboard` ou `/dashboard/sales-finance`, *quando* a tela carregar, *então* o filtro padrão deve ser `Últimos 30 dias` com os presets `Hoje`, `Ontem`, `7 dias`, `30 dias`, `Este mês`, `Mês passado` e `Personalizado`.
   - *Dado* que o usuário escolhe um intervalo customizado maior que 31 dias no dashboard, *quando* tentar aplicar, *então* o seletor deve exibir aviso de limite de 31 dias e impedir a aplicação; no `/dashboard/cash/dre`, os presets `90 dias` e `Todo o período` devem continuar funcionando normalmente.
2. **Quebra de 4 canais e escopo explícito:**
   - *Dado* que existem vendas de PDV, Mesa, Cardápio Digital e Gestor/WhatsApp no período, *quando* abrir `/dashboard` ou `/dashboard/sales-finance`, *então* os 4 canais devem aparecer separadamente com receita, quantidade, share (%) e ticket médio, e todo card deve indicar seu escopo (`Todas as plataformas` ou `Só cardápio digital`).
3. **Semáforo de saúde em `/dashboard`:**
   - *Dado* que há caixa fechado, pedidos online pendentes >15 min, estoque abaixo do mínimo ou `0` pedidos digitais com UTM, *quando* abrir `/dashboard`, *então* o card de Saúde do Sistema deve exibir status `Atenção` ou `Ação imediata` e listar os itens priorizados com CTA navegável.
4. **Comparativo com período anterior e granularidade:**
   - *Dado* um período selecionado em `/dashboard/sales-finance`, *quando* o usuário alternar entre `Dia`, `Semana` e `Mês`, *então* o gráfico de evolução deve plotar a série atual (linha sólida) contra o período anterior equivalente (linha tracejada) e atualizar o delta percentual.
5. **Origem/UTM com captura e estado vazio acionável:**
   - *Dado* que um cliente acessa `/p/:slug?utm_source=instagram&utm_medium=bio&utm_campaign=verao` e finaliza um pedido online, *quando* o pedido for criado e aceito, *então* `onlineOrders.utm` e `sales.utm` devem conter os parâmetros sanitizados e aparecer agrupados em `/dashboard/sales-finance`.
   - *Dado* que existem pedidos digitais no período mas `0` possuem UTM, *quando* abrir `/dashboard/sales-finance`, *então* o bloco Origem/UTM deve exibir `"0 pedidos com UTM de N"` e o estado vazio acionável com botão para copiar link de exemplo com UTM.
6. **Tabela de vendas por produto + exportação:**
   - *Dado* que existem produtos vendidos no período, *quando* o usuário buscar, filtrar por grupo (`Campeões / Promissores / Pouco resultado`), ordenar colunas, paginar ou clicar em `Exportar CSV` / `Exportar XLSX`, *então* a tabela e o arquivo exportado devem refletir os dados corretos com faturamento, unidades, `% das vendas`, preço de cardápio e grupo.

---

## 9. Verificação Obrigatória na Implementação

1. `./node_modules/.bin/vitest run` (todos os testes novos dos módulos analíticos + testes existentes do repositório).
2. `./node_modules/.bin/eslint --fix <arquivos_alterados>` e `./node_modules/.bin/eslint --max-warnings=0 <arquivos_alterados>`.
3. `./node_modules/.bin/tsc --noEmit` (zero erros).
4. `yarn check:amplify --skip-build` (ou build completo antes do push).
