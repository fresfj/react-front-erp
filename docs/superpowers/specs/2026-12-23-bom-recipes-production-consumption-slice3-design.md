# Spec — Fatia 3: Fichas Técnicas (BOM) & `/dashboard/production`

**Data:** 2026-12-23
**Escopo:** Cadastro de Ficha Técnica / Receita (`recipeItems`) em produtos acabados (`/dashboard/products`), cálculo automático de custo teórico da ficha com aplicação opcional no `costPrice`, motor analítico de consumo diário de insumos (`Vendas × Ficha Técnica` + `Ordens de Beneficiamento`), projeção de ruptura com sugestão de compra exportável (CSV/XLSX) e alerta de fichas técnicas incompletas em `/dashboard/production`.
**Metodologia:** Superpowers SDD (Fatia 3 de 3).

---

## 1. Objetivo

Conectar **o que é vendido nos 4 canais** (PDV, Mesas, Cardápio Digital e WhatsApp) com **o consumo real/teórico de insumos e semi-acabados**, permitindo ao gestor:
1. Cadastrar a **Ficha Técnica (BOM)** de cada produto acabado diretamente em `/dashboard/products/:id/edit` (com prévia de custo teórico e botão para sincronizar no preço de custo).
2. Enxergar em `/dashboard/production` a **Grade Diária de Consumo de Insumos (Dia × Insumo)** filtrável por origem (`Todas`, `Vendas (Ficha Técnica)`, `Beneficiamento`).
3. Antecipar **Ruptura de Estoque** (`Sem estoque`, `Crítico ≤ 3d`, `Atenção ≤ 7d`, `OK > 7d`) e gerar **Sugestão de Compra** (horizonte configurável `7d / 14d / 30d`, padrão `14d`) exportável em **CSV** e **Excel (.xlsx)**.
4. Identificar rapidamente **produtos vendidos sem Ficha Técnica cadastrada** (ordenados por receita) para priorizar o cadastro pelos campeões de venda.

---

## 2. Decisões Travadas (Aprovadas)

1. **Modelo de Ficha Técnica no documento `products/{id}` (zero alteração em `firestore.rules` / Cloud Functions):**
   - Campo opcional `recipeItems?: ProductRecipeItem[]` em `Product`:
     ```ts
     export type ProductRecipeItem = {
       ingredientId: string;
       ingredientName: string;
       ingredientSku?: string;
       ingredientType?: ProductType; // 'raw' | 'finished'
       unit: string;
       qtyPerUnit: number; // quantidade consumida por 1 unidade do produto acabado
     };
     ```
   - Permitido selecionar **insumos (`type === 'raw'`)** (exibidos primeiro no seletor) **e produtos acabados/semi-acabados (`type === 'finished'`)**, bloqueando auto-referência (`ingredientId !== currentProduct.id`).
   - Suporte a **explosão segura de ficha técnica** no domínio (até profundidade 2, com proteção contra ciclos via `visited: Set<string>`) — ou contabilização direta do ingrediente sem duplicar; por clareza operacional na grade de consumo, contabilizamos os **ingredientes diretos declarados** na ficha (e caso o produto seja `isCombo` sem `recipeItems` próprios, herdamos automaticamente as fichas dos `comboItems`!).
2. **Fontes de Consumo em `/dashboard/production`:**
   - **Vendas × Ficha Técnica (`sales_bom`):** para cada venda `status === 'completed'` no período, multiplica `saleItem.qty × recipeItem.qtyPerUnit` por data (`America/Sao_Paulo`).
   - **Ordens de Beneficiamento (`processing`):** para cada ordem `status === 'completed'` no período, soma `order.rawQtyUsed` para `order.rawProductId` na data da ordem.
   - **Filtro na UI:** `Todas as origens` (padrão), `Vendas (Ficha Técnica)` ou `Beneficiamento`.
3. **Projeção de Ruptura & Sugestão de Compra:**
   - Estoque atual por ingrediente = soma de `remainingQty` nos lotes `active && remainingQty > 0` de `batches`.
   - Consumo médio diário = `totalConsumedInPeriod / periodDays` (mínimo 1 dia).
   - `daysOfCoverage`:
     - `currentStock <= 0` → `0` (`out_of_stock` / **Sem estoque**)
     - `avgDailyConsumption <= 0` → `null` (`no_consumption` / **Sem consumo no período**)
     - `currentStock / avgDailyConsumption`:
       - `<= 3` → `critical` (**Crítico ≤ 3d**)
       - `<= 7` → `warning` (**Atenção ≤ 7d**)
       - `> 7` → `healthy` (**OK > 7d**)
   - **Sugestão de Compra (`suggestedBuyQty`):** para horizonte selecionado (`targetDays = 7 | 14 | 30`, default `14`):
     - `targetNeed = Math.max(avgDailyConsumption * targetDays, minStock ?? 0)`
     - `suggestedBuyQty = Math.max(0, Math.ceil((targetNeed - currentStock) * 100) / 100)` (arredondado com precisão limpa conforme unidade).
   - **Custo estimado de reposição:** `suggestedBuyQty * effectiveUnitCost` (usando custo médio ponderado dos lotes ativos ou `product.costPrice`).
4. **Padronização da Tela `/dashboard/production` com Fatias 1 & 2:**
   - Migrar o filtro de período de `/dashboard/production` para o `PeriodFilterBar` padrão da Fatia 1 (`DASHBOARD_PERIOD_PRESETS`, default `30d`, `maxRangeDays={31}`, refresh manual + `lastUpdatedAt`) usando o hook SWR `useErpDashboardData` ou um hook dedicado `useProductionDashboardData` compatível com a permissão `processing`. *(Importante: usar hook dedicado `useProductionDashboardData` que lê apenas `processingOrders`, `sales`, `batches` e `products`, sem depender de `payables`/`receivables`, preservando 100% do RBAC do operador com permissão `processing`!)*
   - Preservar todos os cards existentes de Beneficiamento, Lotes Próximos do Vencimento e Produtos Abaixo do Estoque Mínimo, adicionando os 3 novos blocos de BOM/Consumo/Ruptura acima/integrados de forma limpa!

---

## 3. UI — Cadastro de Ficha Técnica em `/dashboard/products`

No `ProductForm` (`src/sections/inventory/product/product-form.tsx`):
- Nova seção colapsável **`Card` + `CardHeader` (`id="recipe"`)** exibida quando `type === 'finished'`:
  - Título: **Ficha Técnica (Composição / BOM)**
  - Subtítulo: *Defina os insumos e semi-acabados consumidos a cada 1 unidade vendida para calcular o CMV e a projeção de consumo em Produção.*
  - Seletor de ingrediente (`Autocomplete` agrupado por `Insumos (Matéria-prima)` e `Semi-acabados / Produtos`), campo `Qtd por unidade` (decimal, ex.: `0.35`, `200`, `1`) com sufixo da unidade do ingrediente, e botão **Adicionar**.
  - Lista dos ingredientes adicionados com edição inline da quantidade, exibição do **custo unitário × qtd = subtotal** e botão remover.
  - Rodapé resumo: **Custo teórico total da ficha (R$)** + margem estimada vs. `salePrice` + botão **"Aplicar no Preço de Custo"** (preenche `costPrice` no formulário com 1 clique!).
  - Se URL tiver hash `#recipe`, a seção abre expandida automaticamente e rola suavemente até ela (usado pelo CTA "Cadastrar ficha" de `/dashboard/production`!).

---

## 4. UI — Evolução de `/dashboard/production`

1. **Header + `PeriodFilterBar` padrão:**
   - `DASHBOARD_PERIOD_PRESETS`, default `30d`, `maxRangeDays={31}`, refresh manual + `lastUpdatedAt`, usando `useProductionDashboardData` (SWR cache 2 min).
2. **Faixa de 4 KPIs de Beneficiamento & Consumo (mantendo o essencial e trazendo visibilidade BOM):**
   - Produção Beneficiada (L/un) + variação
   - Cobertura de Fichas Técnicas (`% da receita vendida com ficha` + `X / Y produtos vendidos`)
   - Insumos em Alerta de Ruptura (`Sem estoque + Crítico ≤ 3d + Atenção ≤ 7d`)
   - Custo Estimado de Reposição (`targetDays` dias)
3. **Bloco 1 — Projeção de Ruptura & Sugestão de Compra (`IngredientStockoutCard`):**
   - Filtro por origem de consumo (`Todas`, `Vendas (Ficha Técnica)`, `Beneficiamento`), seletor de horizonte (`7d`, `14d`, `30d`), busca por insumo, tabs de status (`Todos`, `Sem estoque`, `Crítico ≤ 3d`, `Atenção ≤ 7d`, `OK`), paginação e botões **CSV** e **Excel (.xlsx)** ("Lista de Compras").
   - Colunas: Insumo, Estoque Atual (lotes), Consumo no Período, Média/Dia, Cobertura (dias + badge de status), Sugestão de Compra (+ custo estimado), Ação rápida ("Dar entrada" → `/dashboard/batches/create`).
4. **Bloco 2 — Grade de Consumo Diário de Insumos (`DailyIngredientConsumptionCard`):**
   - Tabela/matriz horizontal com scrollbar mostrando os **Top insumos consumidos × últimos dias do período** (com totais por linha e por dia) + exportação **CSV** e **Excel (.xlsx)**.
5. **Bloco 3 — Alerta de Fichas Técnicas Incompletas (`IncompleteRecipesCard`):**
   - Barra de progresso de cobertura (`% da receita com ficha` e `% dos produtos vendidos com ficha`).
   - Lista dos produtos acabados mais vendidos no período que ainda estão sem `recipeItems`, com receita, qtd vendida e botão **"Cadastrar ficha"** → `/dashboard/products/:id/edit#recipe`.
6. **Bloco 4 (Preservado) — Beneficiamento, Eficiência, Lotes Vencendo e Ordens Recentes:**
   - Todos os gráficos e cards já existentes de Beneficiamento, Perda/Aproveitamento, Ordens Recentes, Lotes Próximos do Vencimento e Estoque Mínimo mantidos intactos e enriquecidos com `ScopeChip` / `ActionableEmptyState`.

---

## 5. Critérios de Aceite

1. `Product` persiste e mapeia `recipeItems` em `createProduct` / `updateProduct` / `listProducts` / `getProduct` sem quebrar produtos existentes (campo 100% opcional).
2. `ProductForm` permite adicionar, editar quantidade e remover ingredientes (`raw` e `finished`, sem autorreferência), exibe custo teórico da ficha e permite aplicar no `costPrice` com 1 clique.
3. Domínio puro (`bom-consumption.ts`) calcula consumo diário (`sales_bom`, `processing`, `all`), herança para combos sem ficha própria, projeção de ruptura (`daysOfCoverage`, `status`), sugestão de compra para `7/14/30` dias e cobertura de fichas incompletas — 100% coberto por testes `vitest`.
4. `/dashboard/production` exibe projeção de ruptura exportável (CSV/XLSX), grade diária de consumo exportável (CSV/XLSX), alerta de fichas incompletas com link direto `#recipe`, e preserva os indicadores de beneficiamento existentes.
5. i18n completo em `pt`, `en`, `es` e gate final 100% verde (`vitest run`, `eslint --max-warnings=0`, `tsc --noEmit`, `yarn check:amplify --skip-build`).
