# Plano de Implementação — Fatia 3: Fichas Técnicas (BOM) & `/dashboard/production`

**Spec de referência:** `docs/superpowers/specs/2026-12-23-bom-recipes-production-consumption-slice3-design.md`
**Data:** 2026-12-23

---

## Mapa de Tarefas (6 Tasks)

### Task 1 — Modelo `ProductRecipeItem` em `src/api/firestore/products.ts` + Helper de Custo de Ficha
- Adicionar `ProductRecipeItem` e `recipeItems?: ProductRecipeItem[]` em `src/api/firestore/products.ts`.
- Atualizar `mapProduct`, `createProduct` e `updateProduct` (incluindo `deleteField()` quando o usuário remover todos os ingredientes de um produto que tinha ficha!).
- Criar `src/sections/inventory/product/recipe-cost.ts` + `src/sections/inventory/product/__tests__/recipe-cost.test.ts`:
  - `calculateRecipeTheoreticalCost(recipeItems, productsById)`
  - `sanitizeRecipeItems(items, selfProductId)` (remove inválidos, auto-referência e consolida duplicados).

### Task 2 — UI de Ficha Técnica (BOM) no `ProductForm` (`src/sections/inventory/product/product-form.tsx`)
- Criar componente limpo e reutilizável `src/sections/inventory/product/product-recipe-section.tsx` (`Card` + `CardHeader` colapsável `id="recipe"`, `Autocomplete` agrupado `Insumos` / `Semi-acabados`, input decimal `qtyPerUnit`, edição inline, resumo de custo teórico + margem vs. `salePrice`, botão "Aplicar no Preço de Custo").
- Integrar `ProductRecipeSection` no `product-form.tsx` (visível quando `type === 'finished'`, auto-expande e scrolla quando `window.location.hash === '#recipe'`).

### Task 3 — Domínio Analítico Puro de Consumo BOM, Ruptura e Fichas Incompletas + Hook SWR
- Criar `src/sections/overview/erp/bom-consumption.ts` + `src/sections/overview/erp/bom-consumption.test.ts`:
  - `computeBomConsumptionAndStockout({ products, sales, processingOrders, batches, bounds, sourceFilter, targetDays })`:
    - `stockoutRows`: estoque atual dos lotes, consumo total no período, média diária, `daysOfCoverage`, `status` (`out_of_stock | critical | warning | healthy | no_consumption`), `suggestedBuyQty`, `estimatedRestockCost`, origem (`salesQty`, `processingQty`).
    - `dailyMatrix`: datas do período (`YYYY-MM-DD`, `DD/MM`) + linhas por insumo com consumo por dia e total.
    - `incompleteRecipes`: produtos acabados vendidos no período sem `recipeItems` (e sem herança completa de combo), ordenados por receita, mais `% de cobertura da receita` e `% de cobertura de produtos`.
    - `summary`: contadores de ruptura (`outOfStockCount`, `criticalCount`, `warningCount`), `totalRestockCost`, `recipeRevenueCoveragePercent`, `recipeProductsCoveragePercent`.
- Criar `src/sections/overview/erp/use-production-dashboard-data.ts`:
  - Hook SWR (cache 2 min por `enterpriseId`) lendo apenas `processingOrders`, `sales`, `batches` e `products` (compatível com permissão `processing`).

### Task 4 — Traduções i18n (`pt`, `en`, `es`)
- Adicionar bloco `productionBom.*` em `src/locales/langs/{pt,en,es}/common.json` (rótulos da ficha técnica no cadastro de produto e dos novos cards de `/dashboard/production`).

### Task 5 — Componentes Visuais de `/dashboard/production` + Evolução de `overview-production-view.tsx`
- Criar em `src/sections/overview/erp/components/`:
  - `ingredient-stockout-card.tsx`: tabs de status, filtro de origem (`Todas / Vendas / Beneficiamento`), seletor de horizonte (`7d / 14d / 30d`), busca, paginação, exportação CSV/XLSX da Lista de Compras e link "Dar entrada".
  - `daily-ingredient-consumption-card.tsx`: grade matricial Dia × Insumo com totais por linha/dia e exportação CSV/XLSX.
  - `incomplete-recipes-card.tsx`: indicador de cobertura (%) + ranking dos produtos vendidos sem ficha técnica + botão "Cadastrar ficha" (`/dashboard/products/:id/edit#recipe`).
- Evoluir `src/sections/overview/erp/view/overview-production-view.tsx`:
  - Migrar para `useProductionDashboardData` + `PeriodFilterBar` padrão (`DASHBOARD_PERIOD_PRESETS`, default `30d`, `maxRangeDays={31}`, refresh manual).
  - Integrar os 3 novos cards mantendo intactos os indicadores, gráficos e alertas existentes de Beneficiamento.

### Task 6 — Gate Final & Ledger SDD
- Rodar:
  1. `./node_modules/.bin/vitest run`
  2. `./node_modules/.bin/eslint --fix` + `./node_modules/.bin/eslint --max-warnings=0` em todos os arquivos alterados/criados
  3. `./node_modules/.bin/tsc --noEmit`
  4. `yarn check:amplify --skip-build`
- Gravar `.superpowers/sdd/progress-2026-12-23-dashboards-slice3.md`.
