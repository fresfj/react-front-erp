# Dashboards ERP (Fatia 1) — `/dashboard`, `/dashboard/sales-finance` e Fundações Analíticas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Evoluir `/dashboard` (saúde operacional em 5 segundos + 4 canais + KPIs com escopo) e `/dashboard/sales-finance` (comparativo com período anterior tracejado + Dia/Semana/Mês, quebra dos 4 canais, Origem/UTM com captura real, tabela paginada/exportável CSV+XLSX de produtos por grupo e estados vazios acionáveis), criando as primitivas compartilhadas que alimentarão as Fatias 2 e 3.

**Architecture:** Camada analítica 100% pura e testada (`vitest`) sob `src/sections/overview/erp/`, cache de sessão em memória (`useErpDashboardData`), primitivas visuais reutilizáveis (`ScopeChip`, `ActionableEmptyState`, `SystemHealthCard`, `PeriodComparisonChart`, `ProductSalesTableCard`, `UtmAttributionCard`), evolução retrocompatível do `PeriodFilterBar` (padrão `30d`, limite `31d` nos dashboards, preservando `90d`/`all` no DRE) e captura leve de UTM via `sessionStorage` + `placeOnlineOrder`/`acceptOnlineOrder` sem novas Cloud Functions nem alteração em `firestore.rules`.

**Tech Stack:** React 18, TypeScript estrito, MUI 5, ApexCharts (`react-apexcharts`), `xlsx` (`^0.18.5`), Day.js, Firebase Firestore + Cloud Functions v2 (`functions/online-orders.js`), Vitest, ESLint (`perfectionist/sort-imports` + `--max-warnings=0`), `tsc --noEmit`.

## Global Constraints

- **Spec de referência:** `docs/superpowers/specs/2026-12-23-dashboards-overview-sales-finance-slice1-design.md`
- **ESLint & TypeScript Zero Warnings:** Antes de concluir qualquer edição em `.ts`/`.tsx`, rodar `./node_modules/.bin/eslint --fix <arquivos>`, `./node_modules/.bin/eslint --max-warnings=0 <arquivos>` e `./node_modules/.bin/tsc --noEmit`.
- **Skeleton Loading:** Preservar `ErpDashboardSkeleton` (`<Skeleton animation="wave" />`); nunca usar `CircularProgress` centralizado de página inteira.
- **Resiliência de Storage (`public-store`):** Todo acesso a `sessionStorage`/`localStorage` em `src/sections/public-store/` deve estar protegido por `try/catch` (regra `.cursor/rules/public-store-ux-perf.mdc`).
- **Zero Novas Cloud Functions / Zero Alterações em `firestore.rules`:** Apenas estender `placeOnlineOrder` e `acceptOnlineOrder` em `functions/online-orders.js`.
- **Idiomas:** Português Brasil (`pt`) padrão + chaves equivalentes em `src/locales/langs/{pt,en,es}/common.json`.
- **RBAC:** `/dashboard/sales-finance` protegido por `permission="dre"`; operador sem `dre` continua vendo `OverviewSellerView` em `/dashboard`.

---

## Mapa de Arquivos

| Arquivo | Ação | Responsabilidade |
|---------|------|------------------|
| `src/components/period-filter/types.ts` | Modificar | Adicionar `yesterday`, `this_month`, `last_month` ao `DateFilterPreset` |
| `src/components/period-filter/resolve-period-bounds.ts` | Modificar | Resolver novos presets + helper `isRangeExceedingMaxDays` + `DASHBOARD_PERIOD_PRESETS` |
| `src/components/period-filter/resolve-period-bounds.test.ts` | Modificar | Testes unitários dos novos presets e limite de 31 dias |
| `src/components/custom-date-range-picker/types.ts` | Modificar | Adicionar prop opcional `errorMessage?: string` |
| `src/components/custom-date-range-picker/custom-date-range-picker.tsx` | Modificar | Renderizar `errorMessage` customizado quando presente |
| `src/components/period-filter/period-filter-bar.tsx` | Modificar | Props `presets`, `maxRangeDays`, `onRefresh`, `refreshing`, `lastUpdatedAt` |
| `src/components/period-filter/index.ts` | Modificar | Exportar `DASHBOARD_PERIOD_PRESETS` e `isRangeExceedingMaxDays` |
| `src/sections/overview/erp/erp-analytics.ts` | Modificar | Atualizar `resolvePreviousPeriodBounds` para `yesterday`, `this_month`, `last_month` |
| `src/api/firestore/online-orders.ts` | Modificar | Tipar `OrderUtmAttribution`, `utm`, `couponCode`, `couponDiscount`, `PlaceOnlineOrderInput.utm` |
| `src/api/firestore/sales.ts` | Modificar | Tipar `orderSource`, `utm`, `couponCode`, `couponDiscount` em `Sale` |
| `src/sections/public-store/public-utm.ts` | Criar | Captura e leitura resiliente (`try/catch`) de parâmetros `utm_*` e `referrer` em `sessionStorage` |
| `src/sections/public-store/__tests__/public-utm.test.ts` | Criar | Testes unitários da captura, sanitização e persistência de UTM |
| `src/sections/public-store/public-storefront-context.tsx` | Modificar | Disparar `captureUtmFromUrl(slug)` ao montar/navegar na vitrine |
| `src/sections/public-store/view/public-checkout-view.tsx` | Modificar | Enviar `utm: readStoredUtm(slug)` em `placeOnlineOrderCf` |
| `src/sections/public-store/view/public-storefront-view.tsx` | Modificar | Enviar `utm: readStoredUtm(slug)` no pedido de mesa via QR (`placeOnlineOrderCf`) |
| `functions/online-orders.js` | Modificar | `sanitizeUtm` em `placeOnlineOrder` + propagação de `orderSource`/`utm`/`coupon*` em `acceptOnlineOrder` |
| `src/sections/overview/erp/channel-analytics.ts` | Criar | Quebra em 4 canais derivados (`pos`, `table`, `online_catalog`, `order_manager`) |
| `src/sections/overview/erp/__tests__/channel-analytics.test.ts` | Criar | Testes dos 4 canais derivados, margens, descontos/cupons e fallback legado |
| `src/sections/overview/erp/period-comparison.ts` | Criar | Série alinhada atual × período anterior com granularidade `day | week | month` |
| `src/sections/overview/erp/__tests__/period-comparison.test.ts` | Criar | Testes de preenchimento de dias zerados, alinhamento e agregação Dia/Semana/Mês |
| `src/sections/overview/erp/product-sales-analytics.ts` | Criar | Performance de produtos + classificação ABC (`champion`, `promising`, `low_result`) |
| `src/sections/overview/erp/__tests__/product-sales-analytics.test.ts` | Criar | Testes de Pareto/grupos, preço de cardápio e margens |
| `src/sections/overview/erp/utm-analytics.ts` | Criar | Consolidação `Origem / Meio / Campanha` e cobertura UTM |
| `src/sections/overview/erp/__tests__/utm-analytics.test.ts` | Criar | Testes de agrupamento UTM e cenário `0` UTMs |
| `src/sections/overview/erp/health-diagnostics.ts` | Criar | Semáforo de saúde operacional e fila priorizada "O que fazer agora" |
| `src/sections/overview/erp/__tests__/health-diagnostics.test.ts` | Criar | Testes de severidade (`healthy`, `attention`, `critical`) e ordenação de ações |
| `src/sections/overview/erp/export-report.ts` | Criar | Exportação unificada CSV (UTF-8 BOM `;`) e XLSX (`xlsx`) |
| `src/sections/overview/erp/__tests__/export-report.test.ts` | Criar | Testes de serialização CSV (escape, BOM, `;`) |
| `src/sections/overview/erp/use-erp-dashboard-data.ts` | Criar | Hook SWR em memória (TTL 2 min) por `enterpriseId` com `refresh()` |
| `src/locales/langs/{pt,en,es}/common.json` | Modificar | Chaves `periodFilter.*` e `dashboardAnalytics.*` em PT, EN e ES |
| `src/sections/overview/erp/components/scope-chip.tsx` | Criar | Tag padronizada de escopo (`Todas as plataformas`, `Só cardápio digital`, `Competência financeira`) |
| `src/sections/overview/erp/components/actionable-empty-state.tsx` | Criar | Estado vazio explicativo com causa + botão CTA |
| `src/sections/overview/erp/components/system-health-card.tsx` | Criar | Card de semáforo operacional + bloco "O que fazer agora" |
| `src/sections/overview/erp/components/period-comparison-chart.tsx` | Criar | Gráfico comparativo linha sólida atual × tracejada anterior + seletor Dia/Semana/Mês |
| `src/sections/overview/erp/components/product-sales-table-card.tsx` | Criar | Tabela completa de vendas por produto (busca, filtro grupo, sort, paginação, CSV/XLSX) |
| `src/sections/overview/erp/components/utm-attribution-card.tsx` | Criar | Bloco Origem/UTM com tabela ou estado vazio + copiar link com UTM |
| `src/sections/overview/erp/components/erp-kpi-card.tsx` | Modificar | Suporte à prop opcional `scope?: DashboardScope` |
| `src/sections/overview/app/view/overview-app-view.tsx` | Modificar | Evoluir `/dashboard` (saúde, 5 KPIs com escopo, 4 canais, top produtos com grupo) |
| `src/sections/overview/erp/view/overview-sales-finance-view.tsx` | Modificar | Evoluir `/dashboard/sales-finance` (6 KPIs, comparativo, 4 canais, UTM, tabela produtos, preservação financeira) |

---

### Task 1: Evolução do `PeriodFilterBar` e `resolvePreviousPeriodBounds`

**Files:**
- Modify: `src/components/period-filter/types.ts`
- Modify: `src/components/period-filter/resolve-period-bounds.ts`
- Modify: `src/components/period-filter/resolve-period-bounds.test.ts`
- Modify: `src/components/period-filter/period-filter-bar.tsx`
- Modify: `src/components/period-filter/index.ts`
- Modify: `src/components/custom-date-range-picker/types.ts`
- Modify: `src/components/custom-date-range-picker/custom-date-range-picker.tsx`
- Modify: `src/sections/overview/erp/erp-analytics.ts`
- Test: `src/sections/overview/erp/__tests__/erp-analytics.test.ts`

**Interfaces:**
- Consumes: `dayjs`, `UseDateRangePickerReturn`
- Produces:
  - `DateFilterPreset = 'today' | 'yesterday' | '7d' | '30d' | 'this_month' | 'last_month' | '90d' | 'all' | 'custom'`
  - `DASHBOARD_PERIOD_PRESETS: Exclude<DateFilterPreset, 'custom'>[]`
  - `isRangeExceedingMaxDays(start, end, maxDays): boolean`
  - `PeriodFilterBar` props adicionais: `presets?`, `maxRangeDays?`, `onRefresh?`, `refreshing?`, `lastUpdatedAt?`

- [ ] **Step 1: Escrever testes falhando em `src/components/period-filter/resolve-period-bounds.test.ts`**

```ts
import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

import {
  resolvePeriodBounds,
  isIsoInPeriodBounds,
  isRangeExceedingMaxDays,
} from './resolve-period-bounds';

describe('resolvePeriodBounds', () => {
  it('all returns null bounds', () => {
    expect(resolvePeriodBounds('all', null, null)).toEqual({ start: null, end: null });
  });

  it('yesterday resolves full previous calendar day', () => {
    const ref = dayjs('2026-12-23T14:30:00');
    const bounds = resolvePeriodBounds('yesterday', null, null, ref);
    expect(bounds.start?.format('YYYY-MM-DD HH:mm')).toBe('2026-12-22 00:00');
    expect(bounds.end?.format('YYYY-MM-DD HH:mm')).toBe('2026-12-22 23:59');
  });

  it('this_month resolves from day 1 to reference day', () => {
    const ref = dayjs('2026-12-23T14:30:00');
    const bounds = resolvePeriodBounds('this_month', null, null, ref);
    expect(bounds.start?.format('YYYY-MM-DD')).toBe('2026-12-01');
    expect(bounds.end?.format('YYYY-MM-DD')).toBe('2026-12-23');
  });

  it('last_month resolves full previous calendar month', () => {
    const ref = dayjs('2026-12-23T14:30:00');
    const bounds = resolvePeriodBounds('last_month', null, null, ref);
    expect(bounds.start?.format('YYYY-MM-DD')).toBe('2026-11-01');
    expect(bounds.end?.format('YYYY-MM-DD')).toBe('2026-11-30');
  });

  it('custom uses provided dates when both set', () => {
    const start = dayjs('2026-11-01');
    const end = dayjs('2026-11-15');
    const bounds = resolvePeriodBounds('custom', start, end);
    expect(bounds.start?.format('YYYY-MM-DD')).toBe('2026-11-01');
    expect(bounds.end?.format('YYYY-MM-DD')).toBe('2026-11-15');
  });
});

describe('isRangeExceedingMaxDays', () => {
  it('allows up to 31 inclusive days and blocks 32 days', () => {
    expect(isRangeExceedingMaxDays(dayjs('2026-12-01'), dayjs('2026-12-31'), 31)).toBe(false);
    expect(isRangeExceedingMaxDays(dayjs('2026-12-01'), dayjs('2027-01-01'), 31)).toBe(true);
  });

  it('returns false when dates are null or inverted', () => {
    expect(isRangeExceedingMaxDays(null, dayjs('2026-12-31'), 31)).toBe(false);
    expect(isRangeExceedingMaxDays(dayjs('2026-12-31'), dayjs('2026-12-01'), 31)).toBe(false);
  });
});

describe('isIsoInPeriodBounds', () => {
  it('passes all when bounds null', () => {
    expect(isIsoInPeriodBounds('2026-01-01T12:00:00.000Z', { start: null, end: null })).toBe(true);
  });

  it('filters outside custom range', () => {
    const bounds = resolvePeriodBounds('custom', dayjs('2026-11-01'), dayjs('2026-11-10'));
    expect(isIsoInPeriodBounds('2026-11-05T12:00:00.000Z', bounds)).toBe(true);
    expect(isIsoInPeriodBounds('2026-10-31T12:00:00.000Z', bounds)).toBe(false);
  });
});
```

- [ ] **Step 2: Rodar o teste para confirmar que falha**

Run: `./node_modules/.bin/vitest run src/components/period-filter/resolve-period-bounds.test.ts`
Expected: FAIL (`isRangeExceedingMaxDays` não exportado e presets novos não tratados).

- [ ] **Step 3: Atualizar `types.ts`, `resolve-period-bounds.ts`, `index.ts`**

Em `src/components/period-filter/types.ts`:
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

Em `src/components/period-filter/resolve-period-bounds.ts`:
```ts
import type { Dayjs } from 'dayjs';

import dayjs from 'dayjs';

import type { DateFilterPreset } from './types';

export type PeriodBounds = { start: Dayjs | null; end: Dayjs | null };

export const DASHBOARD_PERIOD_PRESETS: Exclude<DateFilterPreset, 'custom'>[] = [
  'today',
  'yesterday',
  '7d',
  '30d',
  'this_month',
  'last_month',
];

export const DEFAULT_PERIOD_PRESETS: Exclude<DateFilterPreset, 'custom'>[] = [
  'today',
  '7d',
  '30d',
  '90d',
  'all',
];

/** Resolve inclusive day bounds for filtering timestamps. `all` → null bounds (no filter). */
export function resolvePeriodBounds(
  preset: DateFilterPreset,
  customStart: Dayjs | null | undefined,
  customEnd: Dayjs | null | undefined,
  referenceDate?: Dayjs
): PeriodBounds {
  const now = referenceDate ?? dayjs();
  const end = now.endOf('day');

  if (preset === 'all') {
    return { start: null, end: null };
  }
  if (preset === 'today') {
    return { start: now.startOf('day'), end };
  }
  if (preset === 'yesterday') {
    const y = now.subtract(1, 'day');
    return { start: y.startOf('day'), end: y.endOf('day') };
  }
  if (preset === '7d') {
    return { start: now.subtract(6, 'day').startOf('day'), end };
  }
  if (preset === '30d') {
    return { start: now.subtract(29, 'day').startOf('day'), end };
  }
  if (preset === 'this_month') {
    return { start: now.startOf('month'), end };
  }
  if (preset === 'last_month') {
    const prev = now.subtract(1, 'month');
    return { start: prev.startOf('month'), end: prev.endOf('month') };
  }
  if (preset === '90d') {
    return { start: now.subtract(89, 'day').startOf('day'), end };
  }
  if (customStart && customEnd) {
    return { start: dayjs(customStart).startOf('day'), end: dayjs(customEnd).endOf('day') };
  }
  return { start: null, end: null };
}

export function isRangeExceedingMaxDays(
  start: Dayjs | null | undefined,
  end: Dayjs | null | undefined,
  maxDays: number
): boolean {
  if (!start || !end || maxDays <= 0) return false;
  const s = dayjs(start).startOf('day');
  const e = dayjs(end).startOf('day');
  if (!s.isValid() || !e.isValid() || e.isBefore(s)) return false;
  return e.diff(s, 'day') + 1 > maxDays;
}

export function isIsoInPeriodBounds(iso: string | null | undefined, bounds: PeriodBounds): boolean {
  if (!iso) return false;
  if (!bounds.start && !bounds.end) return true;
  const t = dayjs(iso);
  if (!t.isValid()) return false;
  if (bounds.start && t.isBefore(bounds.start)) return false;
  if (bounds.end && t.isAfter(bounds.end)) return false;
  return true;
}
```

Em `src/components/period-filter/index.ts`, exportar `DASHBOARD_PERIOD_PRESETS`, `DEFAULT_PERIOD_PRESETS`, `isRangeExceedingMaxDays`.

- [ ] **Step 4: Adicionar `errorMessage` no `CustomDateRangePicker` e evoluir `PeriodFilterBar`**

Em `src/components/custom-date-range-picker/types.ts`, adicionar `errorMessage?: string;` em `UseDateRangePickerReturn`.
Em `src/components/custom-date-range-picker/custom-date-range-picker.tsx`, aceitar `errorMessage` e exibir `{errorMessage || 'End date must be later than start date'}` no `FormHelperText`.

Em `src/components/period-filter/period-filter-bar.tsx`:
- Adicionar props opcionais: `presets?: Exclude<DateFilterPreset, 'custom'>[]`, `maxRangeDays?: number`, `onRefresh?: () => void`, `refreshing?: boolean`, `lastUpdatedAt?: string | null`.
- Calcular `exceedsMaxDays = maxRangeDays ? isRangeExceedingMaxDays(rangePicker.startDate, rangePicker.endDate, maxRangeDays) : false`.
- Passar `error={Boolean(rangePicker.error || exceedsMaxDays)}` e `errorMessage` traduzido (`periodFilter.maxRangeError`, default: `Selecione um intervalo de no máximo ${maxRangeDays} dias`) para `CustomDateRangePicker`.
- Quando `onRefresh` for passado, renderizar botão discreto `IconButton` / `Button` (`Atualizar`) com tooltip mostrando `lastUpdatedAt` (HH:mm).

- [ ] **Step 5: Atualizar `resolvePreviousPeriodBounds` em `src/sections/overview/erp/erp-analytics.ts`**

Para `preset === 'last_month'`, retornar o mês anterior ao `last_month` (`start.subtract(1, 'month').startOf('month')` até `endOf('month')`). Para os demais presets (incluindo `yesterday` e `this_month`), manter o cálculo por `spanDays` exato (já funciona para `yesterday` = 1 dia antes e `this_month` = mesmo número de dias imediatamente anteriores). Adicionar caso de teste em `src/sections/overview/erp/__tests__/erp-analytics.test.ts` validando `last_month` e `yesterday`.

- [ ] **Step 6: Validar testes, ESLint e TypeScript + Commit**

Run:
```bash
./node_modules/.bin/vitest run src/components/period-filter/resolve-period-bounds.test.ts src/sections/overview/erp/__tests__/erp-analytics.test.ts
./node_modules/.bin/eslint --fix src/components/period-filter/types.ts src/components/period-filter/resolve-period-bounds.ts src/components/period-filter/resolve-period-bounds.test.ts src/components/period-filter/period-filter-bar.tsx src/components/period-filter/index.ts src/components/custom-date-range-picker/types.ts src/components/custom-date-range-picker/custom-date-range-picker.tsx src/sections/overview/erp/erp-analytics.ts
./node_modules/.bin/eslint --max-warnings=0 src/components/period-filter/types.ts src/components/period-filter/resolve-period-bounds.ts src/components/period-filter/resolve-period-bounds.test.ts src/components/period-filter/period-filter-bar.tsx src/components/period-filter/index.ts src/components/custom-date-range-picker/types.ts src/components/custom-date-range-picker/custom-date-range-picker.tsx src/sections/overview/erp/erp-analytics.ts
./node_modules/.bin/tsc --noEmit
git add src/components/period-filter src/components/custom-date-range-picker src/sections/overview/erp/erp-analytics.ts src/sections/overview/erp/__tests__/erp-analytics.test.ts
git commit -m "feat(period-filter): add yesterday/month presets, 31-day cap and manual refresh"
```

---

### Task 2: Captura e Persistência de UTM + Campos Opcionais de Cupom e `orderSource`

**Files:**
- Modify: `src/api/firestore/online-orders.ts`
- Modify: `src/api/firestore/sales.ts`
- Create: `src/sections/public-store/public-utm.ts`
- Create: `src/sections/public-store/__tests__/public-utm.test.ts`
- Modify: `src/sections/public-store/public-storefront-context.tsx`
- Modify: `src/sections/public-store/view/public-checkout-view.tsx`
- Modify: `src/sections/public-store/view/public-storefront-view.tsx`
- Modify: `functions/online-orders.js`

**Interfaces:**
- Produces:
  - `OrderUtmAttribution` em `src/api/firestore/online-orders.ts` (reexportado em `sales.ts`)
  - `SaleOrderSource = 'online_catalog' | 'table_qr' | 'waiter' | 'whatsapp' | 'order_manager'`
  - `captureUtmFromSearch(slug, search, referrer?): OrderUtmAttribution | null`
  - `readStoredUtm(slug): OrderUtmAttribution | undefined`
  - `buildSampleUtmUrl(origin, slug): string`

- [ ] **Step 1: Escrever teste unitário falhando em `src/sections/public-store/__tests__/public-utm.test.ts`**

```ts
import { it, expect, describe, beforeEach } from 'vitest';

import {
  readStoredUtm,
  parseUtmFromSearch,
  captureUtmFromSearch,
  buildSampleUtmUrl,
} from '../public-utm';

describe('public-utm', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('parses and normalizes utm params from query string', () => {
    const parsed = parseUtmFromSearch(
      '?utm_source=Instagram&utm_medium=Bio&utm_campaign=Acai_Verao&utm_content=Btn1'
    );
    expect(parsed).toEqual({
      source: 'instagram',
      medium: 'bio',
      campaign: 'acai_verao',
      content: 'btn1',
    });
  });

  it('preserves first-touch utm across internal navigation without query params', () => {
    captureUtmFromSearch('minha-loja', '?utm_source=whatsapp&utm_campaign=promo_sexta');
    captureUtmFromSearch('minha-loja', '');
    expect(readStoredUtm('minha-loja')).toEqual({
      source: 'whatsapp',
      campaign: 'promo_sexta',
    });
  });

  it('records external referrer only when no utm params exist', () => {
    captureUtmFromSearch('minha-loja', '', 'https://l.instagram.com/?u=abc', 'app.ds3i.com.br');
    expect(readStoredUtm('minha-loja')).toEqual({ referrer: 'l.instagram.com' });
  });

  it('builds a clean sample UTM URL for the store', () => {
    expect(buildSampleUtmUrl('https://app.ds3i.com.br/', 'acai-raiz')).toBe(
      'https://app.ds3i.com.br/p/acai-raiz?utm_source=instagram&utm_medium=bio&utm_campaign=cardapio'
    );
  });
});
```

- [ ] **Step 2: Rodar teste para verificar falha**

Run: `./node_modules/.bin/vitest run src/sections/public-store/__tests__/public-utm.test.ts`
Expected: FAIL (`public-utm` não existe).

- [ ] **Step 3: Criar `src/sections/public-store/public-utm.ts` e atualizar tipos em `online-orders.ts` e `sales.ts`**

Em `src/api/firestore/online-orders.ts`:
- Exportar `export type OrderUtmAttribution = { source?: string; medium?: string; campaign?: string; content?: string; term?: string; referrer?: string; };`.
- Adicionar `utm?: OrderUtmAttribution; couponCode?: string; couponDiscount?: number;` em `OnlineOrder` e `utm?: OrderUtmAttribution;` em `PlaceOnlineOrderInput`.
- Mapear `utm`, `couponCode`, `couponDiscount` em `mapOnlineOrder` com helper `mapUtm(raw)`.

Em `src/api/firestore/sales.ts`:
- Reexportar `OrderUtmAttribution` de `./online-orders`.
- Adicionar `orderSource?: 'online_catalog' | 'table_qr' | 'waiter' | 'whatsapp' | 'order_manager'; utm?: OrderUtmAttribution; couponCode?: string; couponDiscount?: number;` em `Sale` e mapear em `mapSale`.

Em `src/sections/public-store/public-utm.ts`:
- Implementar `parseUtmFromSearch`, `captureUtmFromSearch`, `readStoredUtm`, `buildSampleUtmUrl`, todos com sanitização (`slice(0, 120)`) e `try/catch` em torno de `window.sessionStorage`.

- [ ] **Step 4: Integrar captura na vitrine e envio no checkout/mesa**

- Em `src/sections/public-store/public-storefront-context.tsx` (`usePublicStorefront`): chamar `captureUtmFromSearch(slug, window.location.search, document.referrer, window.location.hostname)` dentro de `useEffect` quando `slug` mudar.
- Em `src/sections/public-store/view/public-checkout-view.tsx`: incluir `utm: readStoredUtm(slug)` no objeto enviado a `placeOnlineOrderCf`.
- Em `src/sections/public-store/view/public-storefront-view.tsx`: incluir `utm: readStoredUtm(slug)` no `placeOnlineOrderCf` do pedido de mesa via QR.

- [ ] **Step 5: Sanitizar e propagar UTM + `orderSource` em `functions/online-orders.js`**

- Adicionar helper puro `sanitizeUtm(raw)` em `functions/online-orders.js` (campos `source`, `medium`, `campaign`, `content`, `term`, `referrer`, string limpa max 120 chars; retorna `null` se vazio).
- Em `placeOnlineOrder` (linha ~982): adicionar `const utm = sanitizeUtm(request.data?.utm);` e incluir `...(utm ? { utm } : {})` em `docData`.
- Em `acceptOnlineOrder` (linha ~1261): incluir em `batch.set(saleRef, ...)`:
  - `orderSource: order.orderSource || 'online_catalog'`
  - `...(order.utm ? { utm: order.utm } : {})`
  - `...(order.couponCode ? { couponCode: order.couponCode } : {})`
  - `...(Number(order.couponDiscount || 0) > 0 ? { couponDiscount: Number(order.couponDiscount) } : {})`

- [ ] **Step 6: Validar testes, sintaxe Node de `functions/online-orders.js`, ESLint e TypeScript + Commit**

Run:
```bash
./node_modules/.bin/vitest run src/sections/public-store/__tests__/
node --check functions/online-orders.js
./node_modules/.bin/eslint --fix src/api/firestore/online-orders.ts src/api/firestore/sales.ts src/sections/public-store/public-utm.ts src/sections/public-store/__tests__/public-utm.test.ts src/sections/public-store/public-storefront-context.tsx src/sections/public-store/view/public-checkout-view.tsx src/sections/public-store/view/public-storefront-view.tsx
./node_modules/.bin/eslint --max-warnings=0 src/api/firestore/online-orders.ts src/api/firestore/sales.ts src/sections/public-store/public-utm.ts src/sections/public-store/__tests__/public-utm.test.ts src/sections/public-store/public-storefront-context.tsx src/sections/public-store/view/public-checkout-view.tsx src/sections/public-store/view/public-storefront-view.tsx
./node_modules/.bin/tsc --noEmit
git add src/api/firestore/online-orders.ts src/api/firestore/sales.ts src/sections/public-store/public-utm.ts src/sections/public-store/__tests__/public-utm.test.ts src/sections/public-store/public-storefront-context.tsx src/sections/public-store/view/public-checkout-view.tsx src/sections/public-store/view/public-storefront-view.tsx functions/online-orders.js
git commit -m "feat(utm): capture storefront UTM attribution and propagate orderSource to sales"
```

---

### Task 3: Domínio Analítico — 4 Canais Derivados + Evolução Comparativa Dia/Semana/Mês (TDD)

**Files:**
- Create: `src/sections/overview/erp/channel-analytics.ts`
- Create: `src/sections/overview/erp/__tests__/channel-analytics.test.ts`
- Create: `src/sections/overview/erp/period-comparison.ts`
- Create: `src/sections/overview/erp/__tests__/period-comparison.test.ts`

**Interfaces:**
- Consumes: `Sale`, `OnlineOrder`, `PeriodBounds`, `isIsoInPeriodBounds`, `calcGrowthPercent`
- Produces:
  - `DerivedSaleChannel = 'pos' | 'table' | 'online_catalog' | 'order_manager'`
  - `resolveDerivedSaleChannel(sale, onlineOrderById?): DerivedSaleChannel`
  - `computeChannelBreakdown4Way({ sales, onlineOrders, bounds }): ChannelBreakdown4Way`
  - `TimeGranularity = 'day' | 'week' | 'month'`
  - `computePeriodComparisonSeries({ sales, currentBounds, previousBounds, granularity }): PeriodComparisonSeries`

- [ ] **Step 1: Escrever testes unitários falhando para `channel-analytics` e `period-comparison`**

Em `src/sections/overview/erp/__tests__/channel-analytics.test.ts`:
- Testar que 4 vendas (1 `pos`, 1 `table`, 1 `online` com `orderSource: 'online_catalog'`, 1 `online` com `onlineOrderId` apontando para `orderSource: 'whatsapp'`) são separadas nos 4 buckets com receita, pedidos, itens, ticket médio, CMV, margem %, share % e soma `discountAmount + couponDiscount`.
- Testar que vendas canceladas são ignoradas e vendas `online` legadas sem `orderSource` caem em `online_catalog`.

Em `src/sections/overview/erp/__tests__/period-comparison.test.ts`:
- Testar preenchimento de dias zerados entre `start` e `end` (ex.: 5 dias com venda só no dia 3 → array de 5 elementos com zeros nos demais).
- Testar alinhamento do período anterior (tracejado) no mesmo comprimento e cálculo de `revenueDeltaPercent` / `ordersDeltaPercent`.
- Testar agregação `week` e `month`.

- [ ] **Step 2: Rodar testes para confirmar falha**

Run: `./node_modules/.bin/vitest run src/sections/overview/erp/__tests__/channel-analytics.test.ts src/sections/overview/erp/__tests__/period-comparison.test.ts`
Expected: FAIL (arquivos ainda não existem).

- [ ] **Step 3: Implementar `channel-analytics.ts` e `period-comparison.ts`**

Seguir fielmente as interfaces da Seção 4.1 e 4.2 da Spec (`docs/superpowers/specs/2026-12-23-dashboards-overview-sales-finance-slice1-design.md`). Usar `round2` para todos os valores monetários/percentuais e evitar mutações nos arrays de entrada.

- [ ] **Step 4: Rodar testes, ESLint e TypeScript + Commit**

Run:
```bash
./node_modules/.bin/vitest run src/sections/overview/erp/__tests__/channel-analytics.test.ts src/sections/overview/erp/__tests__/period-comparison.test.ts
./node_modules/.bin/eslint --fix src/sections/overview/erp/channel-analytics.ts src/sections/overview/erp/__tests__/channel-analytics.test.ts src/sections/overview/erp/period-comparison.ts src/sections/overview/erp/__tests__/period-comparison.test.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/overview/erp/channel-analytics.ts src/sections/overview/erp/__tests__/channel-analytics.test.ts src/sections/overview/erp/period-comparison.ts src/sections/overview/erp/__tests__/period-comparison.test.ts
./node_modules/.bin/tsc --noEmit
git add src/sections/overview/erp/channel-analytics.ts src/sections/overview/erp/__tests__/channel-analytics.test.ts src/sections/overview/erp/period-comparison.ts src/sections/overview/erp/__tests__/period-comparison.test.ts
git commit -m "feat(analytics): add 4-way channel breakdown and period comparison series"
```

---

### Task 4: Domínio Analítico — Classificação de Produtos ABC, UTM e Saúde Operacional (TDD)

**Files:**
- Create: `src/sections/overview/erp/product-sales-analytics.ts`
- Create: `src/sections/overview/erp/__tests__/product-sales-analytics.test.ts`
- Create: `src/sections/overview/erp/utm-analytics.ts`
- Create: `src/sections/overview/erp/__tests__/utm-analytics.test.ts`
- Create: `src/sections/overview/erp/health-diagnostics.ts`
- Create: `src/sections/overview/erp/__tests__/health-diagnostics.test.ts`

**Interfaces:**
- Produces:
  - `computeProductSalesPerformance({ sales, products, bounds }): ProductSalesPerformanceSummary`
  - `computeUtmAttribution({ onlineOrders, bounds }): UtmAttributionSummary`
  - `computeSystemHealth(input): SystemHealthReport`

- [ ] **Step 1: Escrever testes falhando para os 3 módulos**

- `product-sales-analytics.test.ts`: testar 4 produtos com faturamentos `[500, 300, 150, 50]` (total 1000) → #1 (`prevCumulative=0`) = `champion`, #2 (`prevCumulative=50`) = `promising`, #3 (`prevCumulative=80`) = `promising`, #4 (`prevCumulative=95`) = `low_result`; testar lookup de `menuPrice` em `products` com fallback para preço médio praticado; testar totalizadores por grupo.
- `utm-analytics.test.ts`: testar `0` pedidos com UTM de `5` digitais (`utmCoveragePercent: 0`, `rows: []`), e testar agrupamento por `source | medium | campaign` ordenado por `revenue` desc ignorando pedidos `rejected`/`cancelled`.
- `health-diagnostics.test.ts`: testar cenário 100% saudável (`status: 'healthy'`, `actions: []`), cenário com caixa fechado + pedido preso >15 min (`status: 'critical'`, ações ordenadas `critical` antes de `warning`), cenário somente com estoque baixo e UTM=0 (`status: 'attention'`), e hook futuro `incompleteRecipesCount`.

- [ ] **Step 2: Rodar testes para confirmar falha**

Run: `./node_modules/.bin/vitest run src/sections/overview/erp/__tests__/product-sales-analytics.test.ts src/sections/overview/erp/__tests__/utm-analytics.test.ts src/sections/overview/erp/__tests__/health-diagnostics.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `product-sales-analytics.ts`, `utm-analytics.ts` e `health-diagnostics.ts`**

Seguir exatamente as regras e interfaces das Seções 4.3, 4.4 e 4.5 da Spec.

- [ ] **Step 4: Rodar testes, ESLint e TypeScript + Commit**

Run:
```bash
./node_modules/.bin/vitest run src/sections/overview/erp/__tests__/
./node_modules/.bin/eslint --fix src/sections/overview/erp/product-sales-analytics.ts src/sections/overview/erp/__tests__/product-sales-analytics.test.ts src/sections/overview/erp/utm-analytics.ts src/sections/overview/erp/__tests__/utm-analytics.test.ts src/sections/overview/erp/health-diagnostics.ts src/sections/overview/erp/__tests__/health-diagnostics.test.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/overview/erp/product-sales-analytics.ts src/sections/overview/erp/__tests__/product-sales-analytics.test.ts src/sections/overview/erp/utm-analytics.ts src/sections/overview/erp/__tests__/utm-analytics.test.ts src/sections/overview/erp/health-diagnostics.ts src/sections/overview/erp/__tests__/health-diagnostics.test.ts
./node_modules/.bin/tsc --noEmit
git add src/sections/overview/erp/product-sales-analytics.ts src/sections/overview/erp/__tests__/product-sales-analytics.test.ts src/sections/overview/erp/utm-analytics.ts src/sections/overview/erp/__tests__/utm-analytics.test.ts src/sections/overview/erp/health-diagnostics.ts src/sections/overview/erp/__tests__/health-diagnostics.test.ts
git commit -m "feat(analytics): add product ABC classification, UTM attribution and system health diagnostics"
```

---

### Task 5: Exportação CSV/XLSX (`export-report.ts`) e Cache SWR de Sessão (`use-erp-dashboard-data.ts`)

**Files:**
- Create: `src/sections/overview/erp/export-report.ts`
- Create: `src/sections/overview/erp/__tests__/export-report.test.ts`
- Create: `src/sections/overview/erp/use-erp-dashboard-data.ts`

**Interfaces:**
- Produces:
  - `ExportColumn<T> = { header: string; value: (row: T) => string | number }`
  - `buildCsvContent<T>(columns, rows): string`
  - `exportRowsToCsv<T>(filename, columns, rows): void`
  - `exportRowsToXlsx<T>(filename, sheetName, columns, rows): void`
  - `useErpDashboardData(enterpriseId?: string): { data: ErpDashboardDataset; loading: boolean; refreshing: boolean; lastUpdatedAt: string | null; refresh: () => Promise<void> }`

- [ ] **Step 1: Escrever teste falhando para `buildCsvContent` em `export-report.test.ts`**

Testar presença do BOM `\uFEFF`, separador `;`, escape de valores contendo `;`, `"` e `\n`, e números preservados.

- [ ] **Step 2: Implementar `export-report.ts` (usando `xlsx`) e `use-erp-dashboard-data.ts`**

- `export-report.ts`: `buildCsvContent` + `exportRowsToCsv` (download via `Blob` + `<a download>`) + `exportRowsToXlsx` (`import * as XLSX from 'xlsx'`).
- `use-erp-dashboard-data.ts`: cache `Map<string, { data: ErpDashboardDataset; fetchedAt: number; fetchedAtIso: string }>` com TTL `120_000` ms; carrega em paralelo `listSales`, `listProducts`, `listPayables`, `listReceivables`, `listCustomers`, `listBatches`, `listCashSessions`, `listProcessingOrders`, `listOnlineOrders`, e `getEnterprise(enterpriseId).catch(() => null)` (para ler `onlineStore?.slug` sem falhar se permissão restrita).

- [ ] **Step 3: Validar testes, ESLint e TypeScript + Commit**

Run:
```bash
./node_modules/.bin/vitest run src/sections/overview/erp/__tests__/export-report.test.ts
./node_modules/.bin/eslint --fix src/sections/overview/erp/export-report.ts src/sections/overview/erp/__tests__/export-report.test.ts src/sections/overview/erp/use-erp-dashboard-data.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/overview/erp/export-report.ts src/sections/overview/erp/__tests__/export-report.test.ts src/sections/overview/erp/use-erp-dashboard-data.ts
./node_modules/.bin/tsc --noEmit
git add src/sections/overview/erp/export-report.ts src/sections/overview/erp/__tests__/export-report.test.ts src/sections/overview/erp/use-erp-dashboard-data.ts
git commit -m "feat(analytics): add CSV/XLSX report export and session-cached dashboard data hook"
```

---

### Task 6: Chaves de Internacionalização (`pt`, `en`, `es`)

**Files:**
- Modify: `src/locales/langs/pt/common.json`
- Modify: `src/locales/langs/en/common.json`
- Modify: `src/locales/langs/es/common.json`

**Interfaces:**
- Produces: chaves `periodFilter.{yesterday,thisMonth,lastMonth,maxRangeError,refresh,updatedAt}` e `dashboardAnalytics.{scopes,channels,groups,health,comparison,utm,productTable,empty}` nos 3 idiomas.

- [ ] **Step 1: Adicionar chaves em `pt/common.json`, `en/common.json` e `es/common.json`**

Garantir paridade exata de todas as chaves nos 3 JSONs, com textos naturais em PT-BR (padrão), EN e ES.

- [ ] **Step 2: Validar JSON válido + Commit**

Run:
```bash
node -e "for (const l of ['pt','en','es']) JSON.parse(require('fs').readFileSync('src/locales/langs/'+l+'/common.json','utf8')); console.log('JSON OK')"
git add src/locales/langs/pt/common.json src/locales/langs/en/common.json src/locales/langs/es/common.json
git commit -m "feat(i18n): add dashboard analytics and period filter translations (pt/en/es)"
```

---

### Task 7: Primitivas Visuais Compartilhadas + Suporte de Escopo no `ErpKpiCard`

**Files:**
- Create: `src/sections/overview/erp/components/scope-chip.tsx`
- Create: `src/sections/overview/erp/components/actionable-empty-state.tsx`
- Create: `src/sections/overview/erp/components/system-health-card.tsx`
- Create: `src/sections/overview/erp/components/period-comparison-chart.tsx`
- Create: `src/sections/overview/erp/components/product-sales-table-card.tsx`
- Create: `src/sections/overview/erp/components/utm-attribution-card.tsx`
- Modify: `src/sections/overview/erp/components/erp-kpi-card.tsx`

**Interfaces:**
- Consumes: módulos das Tasks 3, 4, 5 e chaves i18n da Task 6
- Produces:
  - `<ScopeChip scope="all_channels" | "digital_only" | "financial_accrual" />`
  - `<ActionableEmptyState icon title description severity actionLabel actionHref? onAction? />`
  - `<SystemHealthCard report={SystemHealthReport} />`
  - `<PeriodComparisonChart sales currentBounds previousBounds />`
  - `<ProductSalesTableCard rows={ProductSalesPerformanceRow[]} groupTotals={...} />`
  - `<UtmAttributionCard summary={UtmAttributionSummary} storeSlug={string | null} />`
  - `<ErpKpiCard ... scope?: DashboardScope />`

- [ ] **Step 1: Criar `scope-chip.tsx` e `actionable-empty-state.tsx` + adicionar prop `scope` em `erp-kpi-card.tsx`**

- `ScopeChip`: renderiza `<Label variant="soft" color={...}>` compacto com ícone discreto para `all_channels` (`info`), `digital_only` (`primary`) e `financial_accrual` (`default`).
- `ActionableEmptyState`: container centralizado com borda tracejada suave, ícone semântico (`info | warning | error`), título, explicação da causa e botão CTA (`RouterLink` ou `onClick`).
- `ErpKpiCard`: renderiza `<ScopeChip scope={scope} />` acima ou ao lado do título quando `scope` for informado, mantendo compatibilidade total com todas as chamadas atuais.

- [ ] **Step 2: Criar `system-health-card.tsx`**

Exibe o semáforo (`Saudável` verde / `Atenção` âmbar / `Ação imediata` vermelho) com ícone + texto (acessibilidade sem depender só de cor) e lista priorizada **"O que fazer agora"** (até 4 ações com contagem e botão CTA navegável).

- [ ] **Step 3: Criar `period-comparison-chart.tsx`**

- `Card` + `CardHeader` com `<ScopeChip scope="all_channels" />`, toggle de granularidade `Dia | Semana | Mês` (`ToggleButtonGroup` compacto) e seletor `Receita (R$)` | `Pedidos (Qtd)`.
- ApexCharts `type="line"` com `stroke: { width: [3, 2], dashArray: [0, 5], curve: 'smooth' }` plotando `Período atual` (linha sólida) × `Período anterior` (linha tracejada).
- Legenda no topo com total atual, total anterior e `<Label>` de delta percentual.
- Estado vazio acionável quando ambos os períodos estiverem zerados.

- [ ] **Step 4: Criar `product-sales-table-card.tsx`**

- Toolbar com campo de busca (nome/SKU), abas/filtros por grupo (`Todos`, `Campeões`, `Promissores`, `Pouco resultado` com contadores) e botões `CSV` e `XLSX` usando `export-report.ts`.
- Tabela usando `TableHeadCustom` (ordenação por `productName`, `menuPrice`, `qtySold`, `revenue`, `revenueSharePercent`, `marginPercent`) + `TablePaginationCustom` (`5 / 10 / 25`).
- Badges semânticos de grupo (`success`, `info`, `warning`).
- `ActionableEmptyState` quando sem vendas no período.

- [ ] **Step 5: Criar `utm-attribution-card.tsx`**

- `Card` (`id="utm-origin"`) com `<ScopeChip scope="digital_only" />` e subtítulo `"X pedidos com UTM de Y pedidos digitais (Z%)"`.
- Se `summary.ordersWithUtm > 0`: tabela paginada `Origem | Meio | Campanha | Pedidos | Receita | Ticket Médio` + botões CSV/XLSX.
- Se `summary.ordersWithUtm === 0`: `<ActionableEmptyState severity="warning" />` explicando o rastreamento por UTM + botão **"Copiar link com UTM de exemplo"** (copia `buildSampleUtmUrl(window.location.origin, storeSlug)` com `toast.success`, ou direciona para `/dashboard/account/online-store` se `storeSlug` ainda não configurado).

- [ ] **Step 6: Rodar ESLint zero-warnings e `tsc --noEmit` + Commit**

Run:
```bash
./node_modules/.bin/eslint --fix src/sections/overview/erp/components/
./node_modules/.bin/eslint --max-warnings=0 src/sections/overview/erp/components/
./node_modules/.bin/tsc --noEmit
git add src/sections/overview/erp/components/
git commit -m "feat(dashboard): add reusable analytics primitives (health, comparison, product table, UTM, scope)"
```

---

### Task 8: Evolução da Tela `/dashboard` (`overview-app-view.tsx`)

**Files:**
- Modify: `src/sections/overview/app/view/overview-app-view.tsx`

**Interfaces:**
- Consumes: `useErpDashboardData`, `PeriodFilterBar` (`DASHBOARD_PERIOD_PRESETS`, `maxRangeDays={31}`), `computeChannelBreakdown4Way`, `computeProductSalesPerformance`, `computeUtmAttribution`, `computeSystemHealth`, `computeCashFlowObligations`, `SystemHealthCard`, `ScopeChip`, `ActionableEmptyState`, `ErpKpiCard`
- Produces: `/dashboard` respondendo saúde operacional em 5 segundos, 5 KPIs com variação e escopo, 4 canais derivados e CTAs acionáveis.

- [ ] **Step 1: Migrar carregamento para `useErpDashboardData` e `PeriodFilterBar` padrão `'30d'` (`maxRangeDays={31}`)**

- Inicializar `preset` como `'30d'` e `rangePicker` como `dayjs().subtract(29, 'day')` até `dayjs()`.
- Passar `presets={DASHBOARD_PERIOD_PRESETS}`, `maxRangeDays={31}`, `onRefresh={refresh}`, `refreshing={refreshing}`, `lastUpdatedAt={lastUpdatedAt}`.

- [ ] **Step 2: Inserir `SystemHealthCard` logo abaixo do banner executivo e atualizar os 5 KPIs de topo**

- Calcular `healthReport = computeSystemHealth({ cashSessions, onlineOrders, lowStock: alerts.lowStock, expiringBatches: alerts.expiringBatches, payablesOverdue: obligations.payablesOverdue, receivablesOverdue: obligations.receivablesOverdue, utmSummary })`.
- Renderizar `<SystemHealthCard report={healthReport} />` em `xs={12}`.
- Renderizar 5 KPIs (`Faturamento Total`, `Pedidos`, `Ticket Médio`, `Itens Vendidos` com `scope="all_channels"`; e `Taxa de Aceite Online` com `scope="digital_only"`), todos com variação vs. período anterior.

- [ ] **Step 3: Atualizar Donut + lista dos 4 canais derivados, Top 5 Produtos com badge de grupo e Vendas Recentes com badges dos 4 canais**

- Substituir o donut antigo de 2 canais pelo card **Canais de Venda** com os 4 canais (`PDV / Loja`, `Mesas / Salão`, `Cardápio Digital`, `Gestor / WhatsApp`), mostrando donut + lista com receita, pedidos e share (%).
- No Top 5 Produtos: exibir badge semântico (`Campeão` / `Promissor` / `Pouco resultado`) e botão *"Ver tabela completa"* → `/dashboard/sales-finance#products-sales`.
- Nas Vendas Recentes: usar `resolveDerivedSaleChannel(sale, onlineOrderById)` para exibir o badge correto dos 4 canais.
- Trocar `EmptyContent` passivos por `<ActionableEmptyState />`.

- [ ] **Step 4: Validar ESLint zero-warnings e `tsc --noEmit` + Commit**

Run:
```bash
./node_modules/.bin/eslint --fix src/sections/overview/app/view/overview-app-view.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/overview/app/view/overview-app-view.tsx
./node_modules/.bin/tsc --noEmit
git add src/sections/overview/app/view/overview-app-view.tsx
git commit -m "feat(dashboard): evolve /dashboard with health semaphore, 4 channels and scoped KPIs"
```

---

### Task 9: Evolução da Tela `/dashboard/sales-finance` (`overview-sales-finance-view.tsx`)

**Files:**
- Modify: `src/sections/overview/erp/view/overview-sales-finance-view.tsx`

**Interfaces:**
- Consumes: `useErpDashboardData`, `PeriodFilterBar` (`DASHBOARD_PERIOD_PRESETS`, `maxRangeDays={31}`), `computeChannelBreakdown4Way`, `computeProductSalesPerformance`, `computeUtmAttribution`, `PeriodComparisonChart`, `UtmAttributionCard`, `ProductSalesTableCard`, `ScopeChip`, `ActionableEmptyState`
- Produces: `/dashboard/sales-finance` completo conforme Seção 6.3 da Spec, preservando todos os blocos financeiros/fiscais existentes.

- [ ] **Step 1: Migrar carregamento para `useErpDashboardData` e `PeriodFilterBar` padrão `'30d'` (`maxRangeDays={31}`)**

- Inicializar `preset` como `'30d'` e `rangePicker` de 30 dias; conectar `refresh`, `refreshing`, `lastUpdatedAt`.

- [ ] **Step 2: Atualizar Faixa 2 para os 6 KPIs de Vendas & Margem (2 linhas × 3 cards `md={4}`)**

1. **Faturamento (Receita Líquida)** (`scope="all_channels"`, variação vs anterior)
2. **Pedidos** (`scope="all_channels"`, variação vs anterior)
3. **Ticket Médio** (`scope="all_channels"`, variação vs anterior)
4. **Descontos & Cupons** (`scope="all_channels"`, soma `couponDiscount + discountAmount`, variação vs anterior)
5. **CMV Estimado** (`scope="all_channels"`, variação vs anterior)
6. **Margem Bruta** (`scope="all_channels"`, valor `%`, subtítulo `Lucro bruto R$`, variação vs anterior)

- [ ] **Step 3: Inserir `PeriodComparisonChart`, Quebra por 4 Canais (gráfico + tabela Margem por Canal), `UtmAttributionCard` e `ProductSalesTableCard`**

- **Faixa 3:** `<PeriodComparisonChart sales={sales} currentBounds={bounds} previousBounds={prevBounds} />`.
- **Faixa 4:** Gráfico comparativo dos 4 canais (`PDV / Loja`, `Mesas / Salão`, `Cardápio Digital`, `Gestor / WhatsApp`) + Tabela **Margem & Share por Canal** (Canal, Pedidos, Receita, Ticket Médio, CMV, Margem %) com `<ScopeChip scope="all_channels" />`.
- **Faixa 5:** `<UtmAttributionCard summary={utmSummary} storeSlug={onlineStoreSlug} />` (`#utm-origin`).
- **Faixa 6:** `<ProductSalesTableCard rows={productPerf.rows} groupTotals={productPerf.byGroup} />` (`#products-sales`, substituindo a antiga tabela fixa de 8 linhas).

- [ ] **Step 4: Preservar e etiquetar blocos financeiros/fiscais existentes**

- Manter Lucro Líquido + Despesas Operacionais (com variação vs anterior e `ScopeChip`), Peso da Folha, CMV teórico × real, Raio-X Financeiro Diário, Formas de Pagamento, Despesas por Categoria, Contas a Pagar & Receber, Funil Operacional de Pedidos Online (`ScopeChip: digital_only`), Clientes Identificados e `ErpNfceOverviewCard`.
- Substituir estados vazios passivos por `<ActionableEmptyState />`.

- [ ] **Step 5: Validar ESLint zero-warnings e `tsc --noEmit` + Commit**

Run:
```bash
./node_modules/.bin/eslint --fix src/sections/overview/erp/view/overview-sales-finance-view.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/overview/erp/view/overview-sales-finance-view.tsx
./node_modules/.bin/tsc --noEmit
git add src/sections/overview/erp/view/overview-sales-finance-view.tsx
git commit -m "feat(sales-finance): evolve /dashboard/sales-finance with comparison, 4 channels, UTM and product table"
```

---

### Task 10: Verificação Final e Atualização do Ledger SDD

**Files:**
- Modify: `.superpowers/sdd/progress.md`

- [ ] **Step 1: Rodar suíte completa de testes unitários (`vitest`)**

Run: `./node_modules/.bin/vitest run`
Expected: 100% PASS (zero falhas ou regressões).

- [ ] **Step 2: Rodar gate completo de ESLint (zero warnings), TypeScript e Amplify check**

Run:
```bash
./node_modules/.bin/eslint --max-warnings=0 src/components/period-filter src/components/custom-date-range-picker src/api/firestore/online-orders.ts src/api/firestore/sales.ts src/sections/public-store/public-utm.ts src/sections/public-store/__tests__/public-utm.test.ts src/sections/public-store/public-storefront-context.tsx src/sections/public-store/view/public-checkout-view.tsx src/sections/public-store/view/public-storefront-view.tsx src/sections/overview/erp src/sections/overview/app/view/overview-app-view.tsx
./node_modules/.bin/tsc --noEmit
node --check functions/online-orders.js
yarn check:amplify --skip-build
```
Expected: 0 errors, 0 warnings, Amplify check OK.

- [ ] **Step 3: Registrar entrega da Fatia 1 em `.superpowers/sdd/progress.md` e commitar**

Registrar data, spec, plano, commits das Tasks 1–9, resumo de testes/checks executados e nota operacional sobre deploy de `functions/online-orders.js` (`firebase deploy --only functions:placeOnlineOrder,functions:acceptOnlineOrder`) para ativar a persistência de UTM/orderSource em produção.
