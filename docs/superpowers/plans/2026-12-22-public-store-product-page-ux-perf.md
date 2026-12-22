# Vitrine Pública & Cardápio de Mesa — Tela Dedicada de Produto, Recompra, Carrosséis, Cache SWR e Conselho de Qualidade

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir o modal de produto por uma página dedicada (Online e Mesa), adicionar os carrosséis "Peça novamente" (via `localStorage`) e "Mais Pedidos" (com badge `🔥 O favorito!`), tornar o "Peça também" no checkout inteligente com scroll invisível, acelerar a fluidez com cache SWR local + decomposição de componentes memoizados, e registrar o Conselho de 4 Agentes Especialistas para toda evolução de `public-store`.

**Architecture:** Separação estrita entre lógica pura testável (`public-product-slug.ts`, `public-upsell-engine.ts`, `public-reorder-storage.ts`, `public-storefront-cache.ts` com SWR) e componentes React memoizados (`StorefrontLazyImage`, `StorefrontReorderCarousel`, `StorefrontBestSellersCarousel`, `StorefrontProductCard`, `PublicProductDetailView`). A sacola e o snapshot do catálogo passam a persistir em `localStorage` com degradação graciosa para memória, garantindo abertura instantânea e navegação sem perda de estado entre vitrine, produto e checkout.

**Tech Stack:** React 18, TypeScript estrito, MUI 5, React Router v6, Vitest, ESLint (`perfectionist/sort-imports` + `--max-warnings=0`), `tsc --noEmit`.

## Global Constraints

- **ESLint & TypeScript Zero Warnings:** Antes de finalizar qualquer edição em `.ts`/`.tsx`, executar `./node_modules/.bin/eslint --fix <arquivos>`, `./node_modules/.bin/eslint --max-warnings=0 <arquivos>` e `./node_modules/.bin/tsc --noEmit`.
- **Skeleton Loading:** Usar `<Skeleton animation="wave" />` espelhando o layout real (nunca `CircularProgress` centralizado de página inteira).
- **Zero Deploy Obrigatório de Backend:** Todas as melhorias rodam no frontend usando o payload atual de `PublicStorefront` + `localStorage`/`sessionStorage`.
- **Scroll Horizontal Invisível:** `HIDDEN_SCROLLBAR_X_SX` em "Peça novamente", "Mais Pedidos" e "Peça também".
- **Compatibilidade Online + Mesa:** Toda rota e persistência deve suportar `/p/:slug/*` e `/p/:slug/mesa/:tableCode/*`.

---

## Mapa de Arquivos

| Arquivo | Ação | Responsabilidade |
|---------|------|------------------|
| `.agents/skills/public-store-quality-council/SKILL.md` | Criar | Skill persistente com os 4 agentes especialistas (Análise, UX/Performance, Validação, Testes) |
| `.cursor/rules/public-store-ux-perf.mdc` | Criar | Regra Cursor auto-aplicada em `src/sections/public-store/**` e `src/pages/public-store/**` |
| `src/sections/public-store/public-product-slug.ts` | Criar | Slug amigável determinístico e resolução por slug ou ID |
| `src/sections/public-store/__tests__/public-product-slug.test.ts` | Criar | Testes unitários de slug/resolução |
| `src/sections/public-store/public-upsell-engine.ts` | Criar | Motor inteligente de recomendação "Peça também" |
| `src/sections/public-store/__tests__/public-upsell-engine.test.ts` | Criar | Testes unitários do motor de upsell |
| `src/sections/public-store/public-reorder-storage.ts` | Criar | Persistência de pedidos recentes no `localStorage` e reconciliação com catálogo atual |
| `src/sections/public-store/__tests__/public-reorder-storage.test.ts` | Criar | Testes unitários de reorder storage e reconciliação |
| `src/sections/public-store/public-storefront-cache.ts` | Modificar | Adicionar camada SWR em `localStorage` (TTL fresh 2m / stale 30m) |
| `src/sections/public-store/__tests__/public-storefront-cache.test.ts` | Modificar | Estender testes cobrindo SWR, stale refresh e fallback de storage |
| `src/sections/public-store/public-storefront-context.tsx` | Modificar | Integrar SWR (exibição imediata + revalidação silenciosa em background) |
| `src/sections/public-store/public-cart-context.tsx` | Modificar | Persistência da sacola em `localStorage` escopada por loja/mesa |
| `src/sections/public-store/public-store-helpers.ts` | Modificar | Exportar `HIDDEN_SCROLLBAR_X_SX` e helpers de scroll restoration |
| `src/sections/public-store/storefront-lazy-image.tsx` | Criar | Componente leve de imagem nativa (`loading="lazy" decoding="async"`) sem blur pesado |
| `src/sections/public-store/storefront-reorder-carousel.tsx` | Criar | Carrossel "Peça novamente" com mosaico 2x2, lista de itens e CTA verde |
| `src/sections/public-store/storefront-best-sellers-carousel.tsx` | Criar | Carrossel "Mais Pedidos" com badge `🔥 O favorito!` e scroll invisível |
| `src/sections/public-store/storefront-product-card.tsx` | Criar | Card de produto memoizado (`React.memo`) extraído da vitrine |
| `src/sections/public-store/public-store-skeletons.tsx` | Modificar | Adicionar `ProductDetailSkeleton` |
| `src/routes/paths.ts` | Modificar | Adicionar `publicStore.product`, `publicStore.table`, `publicStore.tableProduct` |
| `src/routes/sections/public-store.tsx` | Modificar | Registrar rotas `:slug/produto/:productSlug` e `:slug/mesa/:tableCode/produto/:productSlug` |
| `src/pages/public-store/product-detail.tsx` | Criar | Entrypoint lazy da página de produto |
| `src/sections/public-store/view/public-product-detail-view.tsx` | Criar | Tela dedicada de produto (Online & Mesa) inspirada no Brendi |
| `src/sections/public-store/view/public-storefront-view.tsx` | Modificar | Remover modal de produto, integrar carrosséis + `StorefrontProductCard` + `useDeferredValue` + `contentVisibility` + restauração de scroll + gravação reorder mesa |
| `src/sections/public-store/view/public-checkout-view.tsx` | Modificar | Usar `selectSmartUpsellProducts` e gravar pedido no `public-reorder-storage` ao finalizar |
| `src/sections/public-store/checkout/checkout-step-bag.tsx` | Modificar | Aplicar `HIDDEN_SCROLLBAR_X_SX` e `StorefrontLazyImage` no bloco "Peça também" |
| `src/sections/public-store/view/public-orders-view.tsx` | Modificar | Sincronizar pedidos carregados do servidor para `public-reorder-storage` |

---

### Task 1: Conselho de 4 Agentes Especialistas (Skill Persistente + Regra Cursor)

**Files:**
- Create: `.agents/skills/public-store-quality-council/SKILL.md`
- Create: `.cursor/rules/public-store-ux-perf.mdc`

**Interfaces:**
- Consumes: nenhum
- Produces: skill e regra persistentes aplicadas automaticamente a todas as mudanças em `public-store`.

- [ ] **Step 1: Criar `.agents/skills/public-store-quality-council/SKILL.md`**

```markdown
---
name: public-store-quality-council
description: Conselho de 4 agentes especialistas (Análise, UX/Performance, Validação e Testes) obrigatório para qualquer melhoria ou correção no Cardápio Online (/p/:slug/*) e Cardápio de Mesa (/p/:slug/mesa/:tableCode/*).
---

# Public Store Quality Council (Cardápio Online & Mesa)

Sempre que alterar arquivos em `src/sections/public-store/**`, `src/pages/public-store/**` ou `src/routes/sections/public-store.tsx`, conduza a entrega pelos **4 papéis especialistas** abaixo (via subagentes independentes em entregas médias/grandes, ou checklist rigoroso em patches pequenos):

## 1. Agente Analista de Arquitetura & Fluxo
- Mapear dependências entre `PublicStorefrontView`, `PublicProductDetailView`, `PublicCheckoutView`, `PublicOrdersView` e contextos (`PublicStorefrontContext`, `PublicCartContext`).
- Garantir paridade entre **Cardápio Online** (`/p/:slug`) e **Modo Mesa** (`/p/:slug/mesa/:tableCode`).
- Sinalizar componentes monolíticos (>500 linhas) ou estado acoplado que provoque re-renders em cascata.

## 2. Agente Especialista em UX, Usabilidade & Performance
- **Fluidez 60fps:** `React.memo` em cards/carrosséis, `useDeferredValue` em buscas, `contentVisibility: 'auto'` em seções longas.
- **Imagens leves:** usar `StorefrontLazyImage` (`<img loading="lazy" decoding="async" />`) em listas e carrosséis; evitar `<Image effect="blur" />` em massa.
- **Scroll invisível:** carrosséis horizontais ("Peça novamente", "Mais Pedidos", "Peça também") devem usar `HIDDEN_SCROLLBAR_X_SX`.
- **Cache SWR & Memória Local:** vitrine via SWR em `localStorage`, sacola persistida por escopo loja/mesa, restauração de scroll ao voltar da tela de produto.
- **Skeleton Loading:** nunca usar `CircularProgress` centralizado de página inteira; sempre `<Skeleton animation="wave" />`.

## 3. Agente Validador de Regras & Escopo
- **Loja fechada vs Mesa:** loja fechada bloqueia pedidos online, mas Modo Mesa segue regra própria.
- **Complementos obrigatórios:** validar grupos `required: true` antes de habilitar "Adicionar".
- **"Peça também" inteligente:** nunca sugerir produtos já presentes na sacola nem itens com complementos obrigatórios.
- **"Peça novamente":** reconciliar itens com catálogo vigente (preço atual, pular itens descontinuados com aviso claro).
- **Qualidade estrita:** `eslint --max-warnings=0` e `tsc --noEmit` com 0 erros e 0 warnings.

## 4. Agente de Testes & QA
- Toda regra pura de domínio/storage (`slug`, `upsell`, `reorder`, `cache SWR`) deve ter testes unitários em `src/sections/public-store/__tests__/`.
- Executar `yarn vitest run src/sections/public-store/__tests__` e registrar os resultados reais antes de concluir.
```

- [ ] **Step 2: Criar `.cursor/rules/public-store-ux-perf.mdc`**

```markdown
---
description: Regras obrigatórias de UX, performance e conselho de 4 agentes para Cardápio Online e Mesa (/p/:slug/*)
globs:
  - "src/sections/public-store/**"
  - "src/pages/public-store/**"
  - "src/routes/sections/public-store.tsx"
alwaysApply: false
---

# Cardápio Online & Mesa — UX, Performance e Conselho de Qualidade

Ao editar qualquer arquivo do módulo `public-store`, ler e seguir `.agents/skills/public-store-quality-council/SKILL.md`:

1. **Performance:** não introduzir `<Image effect="blur" />` dentro de listas/carrosséis; usar `StorefrontLazyImage` (`loading="lazy" decoding="async"`), `React.memo` em cards e `useDeferredValue` em buscas.
2. **Scroll invisível:** todo carrossel horizontal deve usar `HIDDEN_SCROLLBAR_X_SX` de `public-store-helpers.ts`.
3. **Resiliência de Storage:** todo acesso a `localStorage`/`sessionStorage` deve estar envolvido em `try/catch`.
4. **Online + Mesa:** toda nova tela/ação deve considerar ambos os modos (`/p/:slug` e `/p/:slug/mesa/:tableCode`).
5. **Gate obrigatório:** rodar `./node_modules/.bin/eslint --max-warnings=0`, `./node_modules/.bin/tsc --noEmit` e `yarn vitest run src/sections/public-store/__tests__`.
```

- [ ] **Step 3: Commit**

```bash
git add .agents/skills/public-store-quality-council/SKILL.md .cursor/rules/public-store-ux-perf.mdc
git commit -m "chore(public-store): add persistent 4-agent quality council skill and Cursor rule"
```

---

### Task 2: Utilitário de Slug de Produto + Testes TDD

**Files:**
- Create: `src/sections/public-store/public-product-slug.ts`
- Test: `src/sections/public-store/__tests__/public-product-slug.test.ts`

**Interfaces:**
- Consumes: `PublicStorefrontProduct` de `src/api/firestore/online-orders`
- Produces:
  - `slugifyText(text: string): string`
  - `buildProductSlug(product: Pick<PublicStorefrontProduct, 'id' | 'name'>, allProducts?: Array<Pick<PublicStorefrontProduct, 'id' | 'name'>>): string`
  - `findProductBySlugOrId<T extends Pick<PublicStorefrontProduct, 'id' | 'name'>>(products: T[], slugOrId: string): T | null`

- [ ] **Step 1: Escrever teste que falha em `src/sections/public-store/__tests__/public-product-slug.test.ts`**

```ts
import { it, expect, describe } from 'vitest';

import {
  slugifyText,
  buildProductSlug,
  findProductBySlugOrId,
} from '../public-product-slug';

// ----------------------------------------------------------------------

describe('public-product-slug', () => {
  it('normaliza acentos, símbolos e espaços para slug amigável', () => {
    expect(
      slugifyText('2x Açaí Ninho Trufado 500ml (Paçoca, Ninho e Creme de Avelã)')
    ).toBe('2x-acai-ninho-trufado-500ml-pacoca-ninho-e-creme-de-avela');
  });

  it('mantém slug limpo quando nome é único na loja e desambigua quando há duplicados', () => {
    const uniqueList = [
      { id: 'prod-111111', name: 'Açaí 500ml' },
      { id: 'prod-222222', name: 'Açaí 700ml' },
    ];
    expect(buildProductSlug(uniqueList[0], uniqueList)).toBe('acai-500ml');

    const dupList = [
      { id: 'abc12345', name: 'Açaí 500ml' },
      { id: 'def67890', name: 'Açaí 500ml' },
    ];
    expect(buildProductSlug(dupList[0], dupList)).toBe('acai-500ml-abc123');
    expect(buildProductSlug(dupList[1], dupList)).toBe('acai-500ml-def678');
  });

  it('resolve produto tanto por slug amigável quanto por ID bruto', () => {
    const products = [
      { id: 'p-1', name: 'Açaí Bombom 500ml' },
      { id: 'p-2', name: 'Suco de Cupuaçu' },
    ];

    expect(findProductBySlugOrId(products, 'acai-bombom-500ml')?.id).toBe('p-1');
    expect(findProductBySlugOrId(products, 'p-2')?.id).toBe('p-2');
    expect(findProductBySlugOrId(products, 'inexistente')).toBeNull();
  });
});
```

- [ ] **Step 2: Rodar teste e confirmar falha**

Run: `yarn vitest run src/sections/public-store/__tests__/public-product-slug.test.ts`
Expected: FAIL (módulo `../public-product-slug` não encontrado)

- [ ] **Step 3: Implementar `src/sections/public-store/public-product-slug.ts`**

```ts
import type { PublicStorefrontProduct } from 'src/api/firestore/online-orders';

// ----------------------------------------------------------------------

type ProductIdentity = Pick<PublicStorefrontProduct, 'id' | 'name'>;

export function slugifyText(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildProductSlug(
  product: ProductIdentity,
  allProducts?: ProductIdentity[]
): string {
  const base = slugifyText(product.name) || product.id;
  if (!allProducts || allProducts.length <= 1) return base;

  const hasCollision = allProducts.some(
    (other) => other.id !== product.id && (slugifyText(other.name) || other.id) === base
  );

  if (!hasCollision) return base;

  const suffix = product.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toLowerCase() || 'item';
  return `${base}-${suffix}`;
}

export function findProductBySlugOrId<T extends ProductIdentity>(
  products: T[],
  slugOrId: string
): T | null {
  const raw = decodeURIComponent(String(slugOrId || '')).trim();
  if (!raw || products.length === 0) return null;

  const byId = products.find((p) => p.id === raw);
  if (byId) return byId;

  const normalized = slugifyText(raw);

  const byExactSlug = products.find((p) => buildProductSlug(p, products) === normalized);
  if (byExactSlug) return byExactSlug;

  return products.find((p) => slugifyText(p.name) === normalized) ?? null;
}
```

- [ ] **Step 4: Rodar teste, ESLint e confirmar PASS**

Run: `yarn vitest run src/sections/public-store/__tests__/public-product-slug.test.ts && ./node_modules/.bin/eslint --max-warnings=0 src/sections/public-store/public-product-slug.ts src/sections/public-store/__tests__/public-product-slug.test.ts`
Expected: PASS (3 tests passed, 0 warnings)

- [ ] **Step 5: Commit**

```bash
git add src/sections/public-store/public-product-slug.ts src/sections/public-store/__tests__/public-product-slug.test.ts
git commit -m "feat(public-store): add deterministic product slug builder and resolver"
```

---

### Task 3: Motor Inteligente de "Peça também" + Testes TDD

**Files:**
- Create: `src/sections/public-store/public-upsell-engine.ts`
- Test: `src/sections/public-store/__tests__/public-upsell-engine.test.ts`

**Interfaces:**
- Consumes: `PublicStorefrontProduct`, `PublicStorefrontComplementGroup`, `PublicCartLine`
- Produces:
  - `selectSmartUpsellProducts(params: { products: PublicStorefrontProduct[]; cartLines: Pick<PublicCartLine, 'productId' | 'unitPrice'>[]; complementGroups?: PublicStorefrontComplementGroup[]; limit?: number }): PublicStorefrontProduct[]`

- [ ] **Step 1: Escrever teste que falha em `src/sections/public-store/__tests__/public-upsell-engine.test.ts`**

```ts
import type {
  PublicStorefrontProduct,
  PublicStorefrontComplementGroup,
} from 'src/api/firestore/online-orders';

import { it, expect, describe } from 'vitest';

import { selectSmartUpsellProducts } from '../public-upsell-engine';

// ----------------------------------------------------------------------

const catalog: PublicStorefrontProduct[] = [
  { id: 'acai-1', name: 'Açaí 500ml', category: 'Açaí', salePrice: 30, featured: true },
  { id: 'acai-2', name: 'Açaí 700ml', category: 'Açaí', salePrice: 40 },
  { id: 'acai-3', name: 'Monte seu Açaí', category: 'Açaí', salePrice: 32 },
  { id: 'beb-1', name: 'Água Mineral', category: 'Bebidas', salePrice: 5, featured: true },
  { id: 'beb-2', name: 'Guaraná Lata', category: 'Bebidas', salePrice: 7 },
  { id: 'beb-3', name: 'Suco Natural', category: 'Bebidas', salePrice: 10 },
  { id: 'sob-1', name: 'Brownie Recheado', category: 'Sobremesas', salePrice: 12, promoActive: true },
];

const groups: PublicStorefrontComplementGroup[] = [
  {
    id: 'g-req',
    name: 'Escolha os acompanhamentos',
    required: true,
    minSelect: 1,
    maxSelect: 3,
    active: true,
    productIds: ['acai-3'],
    options: [{ id: 'o-1', name: 'Granola', price: 0, active: true }],
  },
];

describe('selectSmartUpsellProducts', () => {
  it('nunca sugere produtos já presentes na sacola nem itens com complementos obrigatórios', () => {
    const result = selectSmartUpsellProducts({
      products: catalog,
      cartLines: [{ productId: 'acai-1', unitPrice: 30 }],
      complementGroups: groups,
      limit: 6,
    });

    const ids = result.map((p) => p.id);
    expect(ids).not.toContain('acai-1');
    expect(ids).not.toContain('acai-3');
  });

  it('prioriza categorias complementares ausentes na sacola e diversifica até 2 itens por categoria', () => {
    const result = selectSmartUpsellProducts({
      products: catalog,
      cartLines: [{ productId: 'acai-1', unitPrice: 30 }],
      complementGroups: groups,
      limit: 4,
    });

    // Primeiro deve ser categoria complementar (Bebidas ou Sobremesas), não outro Açaí
    expect(['Bebidas', 'Sobremesas']).toContain(result[0].category);

    // Máximo 2 itens da mesma categoria antes de preencher o restante
    const bebidasCount = result.slice(0, 3).filter((p) => p.category === 'Bebidas').length;
    expect(bebidasCount).toBeLessThanOrEqual(2);
  });
});
```

- [ ] **Step 2: Rodar teste e confirmar falha**

Run: `yarn vitest run src/sections/public-store/__tests__/public-upsell-engine.test.ts`
Expected: FAIL (módulo `../public-upsell-engine` não encontrado)

- [ ] **Step 3: Implementar `src/sections/public-store/public-upsell-engine.ts`**

```ts
import type {
  PublicStorefrontProduct,
  PublicStorefrontComplementGroup,
} from 'src/api/firestore/online-orders';

import type { PublicCartLine } from './public-cart-context';

// ----------------------------------------------------------------------

type SmartUpsellParams = {
  products: PublicStorefrontProduct[];
  cartLines: Array<Pick<PublicCartLine, 'productId' | 'unitPrice'>>;
  complementGroups?: PublicStorefrontComplementGroup[];
  limit?: number;
};

const MAX_PER_CATEGORY_PRIMARY_PASS = 2;

export function selectSmartUpsellProducts({
  products,
  cartLines,
  complementGroups = [],
  limit = 8,
}: SmartUpsellParams): PublicStorefrontProduct[] {
  if (!products.length || limit <= 0) return [];

  const cartProductIds = new Set(cartLines.map((line) => line.productId));

  const requiredComplementProductIds = new Set<string>();
  complementGroups.forEach((group) => {
    if (group.active === false || !group.required) return;
    if (!group.options.some((opt) => opt.active)) return;
    group.productIds.forEach((pid) => requiredComplementProductIds.add(pid));
  });

  const cartCategories = new Set<string>();
  products.forEach((product) => {
    if (cartProductIds.has(product.id) && product.category) {
      cartCategories.add(product.category.trim().toLowerCase());
    }
  });

  const avgCartUnitPrice =
    cartLines.length > 0
      ? cartLines.reduce((acc, line) => acc + (Number(line.unitPrice) || 0), 0) / cartLines.length
      : 0;

  const candidates = products.filter(
    (product) => !cartProductIds.has(product.id) && !requiredComplementProductIds.has(product.id)
  );

  const scored = candidates
    .map((product) => {
      let score = 0;
      const catKey = (product.category || '').trim().toLowerCase();

      if (catKey && !cartCategories.has(catKey)) score += 40;
      if (product.featured) score += 20;
      if (product.promoActive) score += 15;
      if (avgCartUnitPrice > 0 && product.salePrice > 0 && product.salePrice <= avgCartUnitPrice * 0.65) {
        score += 15;
      }

      return { product, catKey: catKey || '__uncategorized__', score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.product.salePrice !== b.product.salePrice) {
        return a.product.salePrice - b.product.salePrice;
      }
      return a.product.name.localeCompare(b.product.name, 'pt-BR');
    });

  const picked: PublicStorefrontProduct[] = [];
  const overflow: PublicStorefrontProduct[] = [];
  const categoryCounts = new Map<string, number>();

  scored.forEach(({ product, catKey }) => {
    const count = categoryCounts.get(catKey) || 0;
    if (count < MAX_PER_CATEGORY_PRIMARY_PASS) {
      picked.push(product);
      categoryCounts.set(catKey, count + 1);
    } else {
      overflow.push(product);
    }
  });

  return [...picked, ...overflow].slice(0, limit);
}
```

- [ ] **Step 4: Rodar teste, ESLint e confirmar PASS**

Run: `yarn vitest run src/sections/public-store/__tests__/public-upsell-engine.test.ts && ./node_modules/.bin/eslint --max-warnings=0 src/sections/public-store/public-upsell-engine.ts src/sections/public-store/__tests__/public-upsell-engine.test.ts`
Expected: PASS (2 tests passed, 0 warnings)

- [ ] **Step 5: Commit**

```bash
git add src/sections/public-store/public-upsell-engine.ts src/sections/public-store/__tests__/public-upsell-engine.test.ts
git commit -m "feat(public-store): add smart upsell recommendation engine for checkout"
```

---

### Task 4: Persistência e Reconciliação de "Peça novamente" + Testes TDD

**Files:**
- Create: `src/sections/public-store/public-reorder-storage.ts`
- Test: `src/sections/public-store/__tests__/public-reorder-storage.test.ts`

**Interfaces:**
- Consumes: `PublicStorefrontProduct`, `SelectedProductComplement`
- Produces:
  - `SavedReorderItem`, `SavedReorderEntry`, `ReconciledReorderEntry`
  - `loadRecentReorderEntries(slug: string): SavedReorderEntry[]`
  - `saveRecentReorderEntry(slug: string, entry: SavedReorderEntry): SavedReorderEntry[]`
  - `syncRecentReorderEntries(slug: string, entries: SavedReorderEntry[]): SavedReorderEntry[]`
  - `reconcileReorderEntry(entry: SavedReorderEntry, catalog: PublicStorefrontProduct[]): ReconciledReorderEntry`

- [ ] **Step 1: Escrever teste que falha em `src/sections/public-store/__tests__/public-reorder-storage.test.ts`**

```ts
import type { PublicStorefrontProduct } from 'src/api/firestore/online-orders';

import { it, expect, describe, beforeEach } from 'vitest';

import {
  reconcileReorderEntry,
  saveRecentReorderEntry,
  loadRecentReorderEntries,
  syncRecentReorderEntries,
} from '../public-reorder-storage';

// ----------------------------------------------------------------------

describe('public-reorder-storage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('salva, deduplica por id e mantém no máximo 5 pedidos recentes ordenados', () => {
    for (let i = 1; i <= 7; i += 1) {
      saveRecentReorderEntry('super-acai', {
        id: `ord-${i}`,
        createdAt: `2026-12-22T10:0${i}:00.000Z`,
        total: i * 10,
        items: [{ productId: `p-${i}`, name: `Produto ${i}`, qty: 1, unitPrice: i * 10 }],
      });
    }

    const list = loadRecentReorderEntries('super-acai');
    expect(list).toHaveLength(5);
    expect(list[0].id).toBe('ord-7');
    expect(list[4].id).toBe('ord-3');
  });

  it('mescla pedidos sincronizados do servidor sem perder os locais', () => {
    saveRecentReorderEntry('super-acai', {
      id: 'local-1',
      createdAt: '2026-12-22T12:00:00.000Z',
      total: 40,
      items: [{ productId: 'p-1', name: 'Açaí', qty: 1, unitPrice: 40 }],
    });

    const merged = syncRecentReorderEntries('super-acai', [
      {
        id: 'srv-1',
        createdAt: '2026-12-22T11:00:00.000Z',
        total: 25,
        items: [{ productId: 'p-2', name: 'Suco', qty: 1, unitPrice: 25 }],
      },
    ]);

    expect(merged.map((m) => m.id)).toEqual(['local-1', 'srv-1']);
  });

  it('reconcilia itens com o catálogo atual atualizando preço/foto e pulando removidos', () => {
    const catalog: PublicStorefrontProduct[] = [
      { id: 'p-1', name: 'Açaí 500ml', salePrice: 35, imageUrl: 'https://img/p1.jpg' },
    ];

    const reconciled = reconcileReorderEntry(
      {
        id: 'ord-1',
        createdAt: '2026-12-22T12:00:00.000Z',
        total: 50,
        items: [
          {
            productId: 'p-1',
            name: 'Açaí 500ml antigo',
            qty: 2,
            unitPrice: 25,
            complements: [
              { groupId: 'g1', groupName: 'Adicional', optionId: 'o1', optionName: 'Ninho', qty: 1, unitPrice: 5 },
            ],
          },
          { productId: 'p-removido', name: 'Item fora', qty: 1, unitPrice: 10 },
        ],
      },
      catalog
    );

    expect(reconciled.skippedCount).toBe(1);
    expect(reconciled.validItems).toHaveLength(1);
    expect(reconciled.validItems[0].unitPrice).toBe(40); // 35 + 5 complemento
    expect(reconciled.validItems[0].imageUrl).toBe('https://img/p1.jpg');
    expect(reconciled.currentTotal).toBe(80); // 40 * 2
  });
});
```

- [ ] **Step 2: Rodar teste e confirmar falha**

Run: `yarn vitest run src/sections/public-store/__tests__/public-reorder-storage.test.ts`
Expected: FAIL (módulo `../public-reorder-storage` não encontrado)

- [ ] **Step 3: Implementar `src/sections/public-store/public-reorder-storage.ts`**

```ts
import type { PublicStorefrontProduct } from 'src/api/firestore/online-orders';
import type { SelectedProductComplement } from 'src/sections/inventory/product/complement-rules';

// ----------------------------------------------------------------------

export type SavedReorderItem = {
  productId: string;
  name: string;
  qty: number;
  unitPrice: number;
  imageUrl?: string;
  complements?: SelectedProductComplement[];
  notes?: string;
};

export type SavedReorderEntry = {
  id: string;
  createdAt: string;
  total: number;
  items: SavedReorderItem[];
};

export type ReconciledReorderItem = SavedReorderItem & {
  product: PublicStorefrontProduct;
};

export type ReconciledReorderEntry = {
  id: string;
  createdAt: string;
  validItems: ReconciledReorderItem[];
  skippedCount: number;
  currentTotal: number;
};

const MAX_REORDER_ENTRIES = 5;
const STORAGE_KEY = (slug: string) => `onlineStore:recentOrders:v1:${slug}`;

function normalizeAndLimit(entries: SavedReorderEntry[]): SavedReorderEntry[] {
  const byId = new Map<string, SavedReorderEntry>();

  entries.forEach((entry) => {
    if (!entry?.id || !Array.isArray(entry.items) || entry.items.length === 0) return;
    const prev = byId.get(entry.id);
    if (!prev || (entry.createdAt || '') >= (prev.createdAt || '')) {
      byId.set(entry.id, entry);
    }
  });

  return Array.from(byId.values())
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, MAX_REORDER_ENTRIES);
}

function writeEntries(slug: string, entries: SavedReorderEntry[]): SavedReorderEntry[] {
  const normalized = normalizeAndLimit(entries);
  if (slug && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY(slug), JSON.stringify(normalized));
    } catch {
      // ignore quota/private storage errors
    }
  }
  return normalized;
}

export function loadRecentReorderEntries(slug: string): SavedReorderEntry[] {
  if (!slug || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY(slug));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeAndLimit(parsed as SavedReorderEntry[]);
  } catch {
    return [];
  }
}

export function saveRecentReorderEntry(
  slug: string,
  entry: SavedReorderEntry
): SavedReorderEntry[] {
  const current = loadRecentReorderEntries(slug);
  return writeEntries(slug, [entry, ...current]);
}

export function syncRecentReorderEntries(
  slug: string,
  entries: SavedReorderEntry[]
): SavedReorderEntry[] {
  if (!entries.length) return loadRecentReorderEntries(slug);
  const current = loadRecentReorderEntries(slug);
  return writeEntries(slug, [...entries, ...current]);
}

export function reconcileReorderEntry(
  entry: SavedReorderEntry,
  catalog: PublicStorefrontProduct[]
): ReconciledReorderEntry {
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const validItems: ReconciledReorderItem[] = [];
  let skippedCount = 0;

  entry.items.forEach((item) => {
    const product = byId.get(item.productId);
    if (!product || item.qty <= 0) {
      skippedCount += 1;
      return;
    }

    const complementsSum = (item.complements || []).reduce(
      (acc, comp) => acc + (Number(comp.unitPrice) || 0) * (Number(comp.qty) || 0),
      0
    );
    const unitPrice = Math.round((product.salePrice + complementsSum) * 100) / 100;

    validItems.push({
      ...item,
      name: product.name,
      imageUrl: product.imageUrl || item.imageUrl,
      unitPrice,
      product,
    });
  });

  const currentTotal =
    Math.round(validItems.reduce((acc, item) => acc + item.unitPrice * item.qty, 0) * 100) / 100;

  return {
    id: entry.id,
    createdAt: entry.createdAt,
    validItems,
    skippedCount,
    currentTotal,
  };
}
```

- [ ] **Step 4: Rodar teste, ESLint e confirmar PASS**

Run: `yarn vitest run src/sections/public-store/__tests__/public-reorder-storage.test.ts && ./node_modules/.bin/eslint --max-warnings=0 src/sections/public-store/public-reorder-storage.ts src/sections/public-store/__tests__/public-reorder-storage.test.ts`
Expected: PASS (3 tests passed, 0 warnings)

- [ ] **Step 5: Commit**

```bash
git add src/sections/public-store/public-reorder-storage.ts src/sections/public-store/__tests__/public-reorder-storage.test.ts
git commit -m "feat(public-store): add localStorage reorder history and catalog reconciliation"
```

---

### Task 5: Cache Local SWR (`localStorage`) + Sacola Persistida por Loja/Mesa

**Files:**
- Modify: `src/sections/public-store/public-storefront-cache.ts`
- Modify: `src/sections/public-store/__tests__/public-storefront-cache.test.ts`
- Modify: `src/sections/public-store/public-storefront-context.tsx`
- Modify: `src/sections/public-store/public-cart-context.tsx`

**Interfaces:**
- Consumes: `PublicStorefront`
- Produces:
  - `createStorefrontCacheStore(fetcher, options?)` com `get(slug)`, `isStale(slug)`, `hydrate(slug, data)`, `ensure(slug)`, `refresh(slug)` persistindo em `localStorage` (`onlineStore:storefrontSnapshot:v1:${slug}`, `freshTtlMs = 2min`, `staleTtlMs = 30min`).
  - `PublicCartProvider` sincronizando automaticamente `lines` no `localStorage` conforme a rota atual (`/p/:slug` ou `/p/:slug/mesa/:tableCode`).

- [ ] **Step 1: Estender `src/sections/public-store/__tests__/public-storefront-cache.test.ts` com testes de SWR em `localStorage`**

Adicionar ao arquivo existente:
```ts
  it('hidrata imediatamente do localStorage dentro do TTL stale e marca isStale corretamente', async () => {
    window.localStorage.clear();
    let now = 1_000_000;
    const fetcher = vi.fn(async (slug: string) => makeStore(slug));

    const firstCache = createStorefrontCacheStore(fetcher, {
      now: () => now,
      freshTtlMs: 60_000,
      staleTtlMs: 600_000,
    });
    await firstCache.ensure('super-acai');
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Nova instância após reload (memória vazia), 2 minutos depois -> ainda dentro do stale TTL
    now += 120_000;
    const secondCache = createStorefrontCacheStore(fetcher, {
      now: () => now,
      freshTtlMs: 60_000,
      staleTtlMs: 600_000,
    });

    const cached = secondCache.get('super-acai');
    expect(cached?.storeName).toBe('Loja super-acai');
    expect(secondCache.isStale('super-acai')).toBe(true);
  });
```

- [ ] **Step 2: Atualizar `src/sections/public-store/public-storefront-cache.ts` com suporte SWR em `localStorage`**

```ts
import type { PublicStorefront } from 'src/api/firestore/online-orders';

// ----------------------------------------------------------------------

export type StorefrontFetcher = (slug: string) => Promise<PublicStorefront>;

export type StorefrontCacheOptions = {
  freshTtlMs?: number;
  staleTtlMs?: number;
  now?: () => number;
};

type CachedRecord = {
  data: PublicStorefront;
  savedAt: number;
};

const DEFAULT_FRESH_TTL_MS = 2 * 60 * 1000; // 2 minutos
const DEFAULT_STALE_TTL_MS = 30 * 60 * 1000; // 30 minutos
const STORAGE_KEY = (slug: string) => `onlineStore:storefrontSnapshot:v1:${slug}`;

function readFromStorage(slug: string, now: number, staleTtlMs: number): CachedRecord | null {
  if (!slug || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY(slug));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedRecord>;
    if (!parsed?.data || typeof parsed.savedAt !== 'number') return null;
    if (now - parsed.savedAt > staleTtlMs) {
      window.localStorage.removeItem(STORAGE_KEY(slug));
      return null;
    }
    return { data: parsed.data, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

function writeToStorage(slug: string, record: CachedRecord): void {
  if (!slug || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY(slug), JSON.stringify(record));
  } catch {
    // ignore quota/private storage errors
  }
}

export function createStorefrontCacheStore(
  fetcher: StorefrontFetcher,
  options: StorefrontCacheOptions = {}
) {
  const freshTtlMs = options.freshTtlMs ?? DEFAULT_FRESH_TTL_MS;
  const staleTtlMs = options.staleTtlMs ?? DEFAULT_STALE_TTL_MS;
  const nowFn = options.now ?? (() => Date.now());

  const bySlug = new Map<string, CachedRecord>();
  const inFlight = new Map<string, Promise<PublicStorefront>>();

  const getRecord = (slug: string): CachedRecord | null => {
    const mem = bySlug.get(slug);
    if (mem) return mem;

    const persisted = readFromStorage(slug, nowFn(), staleTtlMs);
    if (persisted) {
      bySlug.set(slug, persisted);
      return persisted;
    }
    return null;
  };

  const get = (slug: string): PublicStorefront | null => getRecord(slug)?.data ?? null;

  const isStale = (slug: string): boolean => {
    const record = getRecord(slug);
    if (!record) return true;
    return nowFn() - record.savedAt >= freshTtlMs;
  };

  const hydrate = (slug: string, data: PublicStorefront): void => {
    if (!slug) return;
    const record: CachedRecord = { data, savedAt: nowFn() };
    bySlug.set(slug, record);
    writeToStorage(slug, record);
  };

  const fetchFresh = (slug: string): Promise<PublicStorefront> => {
    const running = inFlight.get(slug);
    if (running) return running;

    const promise = fetcher(slug)
      .then((data) => {
        const record: CachedRecord = { data, savedAt: nowFn() };
        bySlug.set(slug, record);
        writeToStorage(slug, record);
        return data;
      })
      .finally(() => {
        inFlight.delete(slug);
      });

    inFlight.set(slug, promise);
    return promise;
  };

  const ensure = (slug: string): Promise<PublicStorefront> => {
    const record = getRecord(slug);
    if (record) return Promise.resolve(record.data);
    return fetchFresh(slug);
  };

  return {
    get,
    isStale,
    hydrate,
    ensure,
    refresh: fetchFresh,
  };
}
```

- [ ] **Step 3: Atualizar `public-storefront-context.tsx` para revalidar em background quando `isStale(slug)` for `true`**

No `usePublicStorefront`: quando `ctx.getCached(slug)` existir, definir `setLoading(false)` imediatamente e, se `ctx.isStale(slug)` for verdadeiro, disparar `ctx.refreshStore(slug).catch(() => undefined)` silenciosamente em background.

- [ ] **Step 4: Atualizar `public-cart-context.tsx` para persistir a sacola no `localStorage` por escopo (`slug` + `tableCode`)**

Usar `useLocation()` (já dentro do `Router` em `publicStoreRoutes`) para derivar o escopo:
- Regex `/^\/p\/([^/]+)(?:\/mesa\/([^/]+))?/` → chave `onlineStore:cart:v1:${slug}` ou `onlineStore:cart:v1:${slug}:mesa:${tableCode}`.
- Ler do `localStorage` ao mudar de escopo e salvar em `useEffect` sempre que `lines` mudar (com `try/catch`).

- [ ] **Step 5: Rodar testes, ESLint e `tsc --noEmit`**

Run: `yarn vitest run src/sections/public-store/__tests__/public-storefront-cache.test.ts && ./node_modules/.bin/eslint --max-warnings=0 src/sections/public-store/public-storefront-cache.ts src/sections/public-store/public-storefront-context.tsx src/sections/public-store/public-cart-context.tsx src/sections/public-store/__tests__/public-storefront-cache.test.ts && ./node_modules/.bin/tsc --noEmit`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/sections/public-store/public-storefront-cache.ts src/sections/public-store/public-storefront-context.tsx src/sections/public-store/public-cart-context.tsx src/sections/public-store/__tests__/public-storefront-cache.test.ts
git commit -m "feat(public-store): add SWR localStorage cache for storefront and persisted cart per store/table"
```

---

### Task 6: Componentes Leves e Carrosséis com Scroll Invisível

**Files:**
- Modify: `src/sections/public-store/public-store-helpers.ts`
- Modify: `src/sections/public-store/public-store-skeletons.tsx`
- Create: `src/sections/public-store/storefront-lazy-image.tsx`
- Create: `src/sections/public-store/storefront-reorder-carousel.tsx`
- Create: `src/sections/public-store/storefront-best-sellers-carousel.tsx`
- Create: `src/sections/public-store/storefront-product-card.tsx`

**Interfaces:**
- Consumes: `PublicStorefrontProduct`, `ReconciledReorderEntry`
- Produces:
  - `HIDDEN_SCROLLBAR_X_SX`, `saveStorefrontScrollPosition(key)`, `consumeStorefrontScrollPosition(key)` em `public-store-helpers.ts`
  - `ProductDetailSkeleton` em `public-store-skeletons.tsx`
  - `StorefrontLazyImage`
  - `StorefrontReorderCarousel`
  - `StorefrontBestSellersCarousel`
  - `StorefrontProductCard`

- [ ] **Step 1: Exportar `HIDDEN_SCROLLBAR_X_SX` e helpers de scroll em `public-store-helpers.ts`**

```ts
export const HIDDEN_SCROLLBAR_X_SX = {
  display: 'flex',
  overflowX: 'auto',
  scrollbarWidth: 'none',
  msOverflowStyle: 'none',
  WebkitOverflowScrolling: 'touch',
  scrollSnapType: 'x proximity',
  '&::-webkit-scrollbar': {
    display: 'none',
  },
} as const;

export function saveStorefrontScrollPosition(pathKey: string): void {
  if (!pathKey || typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`onlineStore:scrollY:${pathKey}`, String(window.scrollY || 0));
  } catch {
    // ignore storage errors
  }
}

export function consumeStorefrontScrollPosition(pathKey: string): number | null {
  if (!pathKey || typeof window === 'undefined') return null;
  try {
    const key = `onlineStore:scrollY:${pathKey}`;
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    window.sessionStorage.removeItem(key);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}
```

- [ ] **Step 2: Criar `StorefrontLazyImage` (`src/sections/public-store/storefront-lazy-image.tsx`)**

Componente `React.memo` que renderiza `<Box component="img" loading="lazy" decoding="async" ... />` com `objectFit: 'cover'`, fallback de ícone `solar:bag-smile-bold-duotone` em caso de ausência/erro de URL e zero overhead de `LazyLoadImage effect="blur"`.

- [ ] **Step 3: Criar `StorefrontReorderCarousel` (`src/sections/public-store/storefront-reorder-carousel.tsx`)**

Carrossel memoizado com título `Peça novamente`, scroll horizontal invisível (`HIDDEN_SCROLLBAR_X_SX`), card `minWidth: 280`, mosaico 2x2 (`100x100px`) das imagens dos itens, lista dos 3 primeiros itens com pill de quantidade (`2x`), linha `+N outros`, total em negrito e ação verde `Adicionar à sacola` com ícone `+`.

- [ ] **Step 4: Criar `StorefrontBestSellersCarousel` (`src/sections/public-store/storefront-best-sellers-carousel.tsx`)**

Carrossel memoizado com título `Mais Pedidos`, scroll horizontal invisível (`HIDDEN_SCROLLBAR_X_SX`), cards `width: { xs: 168, sm: 188 }`, imagem `1:1` com `StorefrontLazyImage`, badge `🔥 O favorito!` (`position: 'absolute', top: 8, left: 8, zIndex: 2`, fundo laranja translúcido `rgba(253, 186, 116, 0.92)`, texto `#7C2D12`, `fontSize: 10`, `fontWeight: 700`), nome truncado em 2 linhas, preço e clique navegando para a tela do produto.

- [ ] **Step 5: Criar `StorefrontProductCard` (`src/sections/public-store/storefront-product-card.tsx`)**

Card de produto horizontal memoizado (`React.memo`) extraído da vitrine, utilizando `StorefrontLazyImage`, highlight de busca, badges (`ProductImageBadges` + `🔥 O favorito!` opcional), preço atual/riscado e pill de quantidade na sacola.

- [ ] **Step 6: Adicionar `ProductDetailSkeleton` em `src/sections/public-store/public-store-skeletons.tsx`**

Espelha o layout responsivo (2 colunas desktop / 1 coluna mobile) com `<Skeleton animation="wave" />` para imagem, título, descrição, grupos de complementos e barra inferior fixa.

- [ ] **Step 7: Rodar ESLint e `tsc --noEmit` + Commit**

Run: `./node_modules/.bin/eslint --fix src/sections/public-store/public-store-helpers.ts src/sections/public-store/public-store-skeletons.tsx src/sections/public-store/storefront-lazy-image.tsx src/sections/public-store/storefront-reorder-carousel.tsx src/sections/public-store/storefront-best-sellers-carousel.tsx src/sections/public-store/storefront-product-card.tsx && ./node_modules/.bin/eslint --max-warnings=0 src/sections/public-store/public-store-helpers.ts src/sections/public-store/public-store-skeletons.tsx src/sections/public-store/storefront-lazy-image.tsx src/sections/public-store/storefront-reorder-carousel.tsx src/sections/public-store/storefront-best-sellers-carousel.tsx src/sections/public-store/storefront-product-card.tsx && ./node_modules/.bin/tsc --noEmit`

```bash
git add src/sections/public-store/public-store-helpers.ts src/sections/public-store/public-store-skeletons.tsx src/sections/public-store/storefront-lazy-image.tsx src/sections/public-store/storefront-reorder-carousel.tsx src/sections/public-store/storefront-best-sellers-carousel.tsx src/sections/public-store/storefront-product-card.tsx
git commit -m "feat(public-store): add memoized product card, lazy image, reorder and best-sellers carousels"
```

---

### Task 7: Tela Dedicada de Produto + Rotas Online & Mesa

**Files:**
- Modify: `src/routes/paths.ts`
- Modify: `src/routes/sections/public-store.tsx`
- Create: `src/pages/public-store/product-detail.tsx`
- Create: `src/sections/public-store/view/public-product-detail-view.tsx`

**Interfaces:**
- Consumes: `usePublicStorefront`, `usePublicCart`, `findProductBySlugOrId`, `ProductComplementsSelector`, `ProductDetailSkeleton`, `IncrementerButton`
- Produces: rotas `/p/:slug/produto/:productSlug` e `/p/:slug/mesa/:tableCode/produto/:productSlug`

- [ ] **Step 1: Adicionar helpers de rota em `src/routes/paths.ts`**

```ts
  publicStore: {
    root: (slug: string) => `/p/${slug}`,
    table: (slug: string, tableCode: string) => `/p/${slug}/mesa/${tableCode}`,
    product: (slug: string, productSlug: string) => `/p/${slug}/produto/${productSlug}`,
    tableProduct: (slug: string, tableCode: string, productSlug: string) =>
      `/p/${slug}/mesa/${tableCode}/produto/${productSlug}`,
    checkout: (slug: string) => `/p/${slug}/checkout`,
    orders: (slug: string) => `/p/${slug}/orders`,
    order: (slug: string, orderId: string) => `/p/${slug}/order/${orderId}`,
  },
```

- [ ] **Step 2: Registrar rotas lazy em `src/routes/sections/public-store.tsx`**

```tsx
const ProductDetailPage = lazy(() => import('src/pages/public-store/product-detail'));
// em children:
{ path: ':slug/produto/:productSlug', element: <ProductDetailPage /> },
{ path: ':slug/mesa/:tableCode/produto/:productSlug', element: <ProductDetailPage /> },
```

- [ ] **Step 3: Criar `src/pages/public-store/product-detail.tsx` e `src/sections/public-store/view/public-product-detail-view.tsx`**

Implementar tela inspirada no Brendi:
- Header sticky com botão voltar, nome da loja (ou `Mesa X`), botão compartilhar link do produto.
- Aviso de loja fechada no topo quando `!isTableMode && !openStatus.isOpen`.
- Foto principal com clique para Lightbox + badges (`🔥 O favorito!` quando `featured`, `ProductImageBadges`).
- Nome, descrição, "Serve X pessoas", itens do combo, preço (com "A partir de" se houver complementos e preço riscado se `promoActive`).
- `ProductComplementsSelector` (reaproveitado) + campo `Observações?`.
- Barra fixa inferior (`position: 'sticky', bottom: 0`) com `IncrementerButton` + botão `Adicionar • R$ XX,XX` (ou `Atualizar` + botão remover quando item simples já estiver na sacola).
- `PublicStoreSeoHead` atualizado com o nome e imagem do produto.
- `ProductDetailSkeleton` quando `loading && !store`.

- [ ] **Step 4: Rodar ESLint e `tsc --noEmit` + Commit**

Run: `./node_modules/.bin/eslint --fix src/routes/paths.ts src/routes/sections/public-store.tsx src/pages/public-store/product-detail.tsx src/sections/public-store/view/public-product-detail-view.tsx && ./node_modules/.bin/eslint --max-warnings=0 src/routes/paths.ts src/routes/sections/public-store.tsx src/pages/public-store/product-detail.tsx src/sections/public-store/view/public-product-detail-view.tsx && ./node_modules/.bin/tsc --noEmit`

```bash
git add src/routes/paths.ts src/routes/sections/public-store.tsx src/pages/public-store/product-detail.tsx src/sections/public-store/view/public-product-detail-view.tsx
git commit -m "feat(public-store): add dedicated product detail page for online and table routes"
```

---

### Task 8: Integração na Vitrine, Checkout e Meus Pedidos + Otimizações de Fluidez

**Files:**
- Modify: `src/sections/public-store/view/public-storefront-view.tsx`
- Modify: `src/sections/public-store/view/public-checkout-view.tsx`
- Modify: `src/sections/public-store/checkout/checkout-step-bag.tsx`
- Modify: `src/sections/public-store/view/public-orders-view.tsx`

**Interfaces:**
- Consumes: `buildProductSlug`, `selectSmartUpsellProducts`, `saveRecentReorderEntry`, `loadRecentReorderEntries`, `syncRecentReorderEntries`, `reconcileReorderEntry`, `StorefrontReorderCarousel`, `StorefrontBestSellersCarousel`, `StorefrontProductCard`, `HIDDEN_SCROLLBAR_X_SX`, `StorefrontLazyImage`
- Produces: fluxo completo integrado ponta a ponta.

- [ ] **Step 1: Atualizar `public-storefront-view.tsx`**
  - Remover completamente o `<Dialog>` de produto, estados `selectedProduct`, `qty`, `itemNotes`, `complementSelections`, `complementValidationSummary`, `modalTotal`, `existingInCart`, `handleAddProduct`, `handleRemoveFromModal`.
  - Criar `handleOpenProduct(product)` que salva o scroll com `saveStorefrontScrollPosition(location.pathname)` e navega para `isTableMode ? paths.publicStore.tableProduct(slug, tableCode, buildProductSlug(product, store.products)) : paths.publicStore.product(slug, buildProductSlug(product, store.products))`.
  - Restaurar scroll ao montar/recarregar vitrine via `consumeStorefrontScrollPosition(location.pathname)`.
  - Usar `useDeferredValue(searchQuery)` para filtrar o catálogo sem travar digitação.
  - Renderizar `StorefrontReorderCarousel` ("Peça novamente") e `StorefrontBestSellersCarousel` ("Mais Pedidos" com `🔥 O favorito!`) quando `!deferredSearchQuery.trim()`.
  - Substituir o card inline de produto pelo `StorefrontProductCard` memoizado e adicionar `contentVisibility: 'auto', containIntrinsicSize: '1px 320px'` nos blocos de categoria.
  - Ao enviar pedido no modo mesa com sucesso, salvar entrada em `saveRecentReorderEntry(slug, ...)`.

- [ ] **Step 2: Atualizar `public-checkout-view.tsx` e `checkout-step-bag.tsx`**
  - Em `public-checkout-view.tsx`: trocar cálculo manual de `upsellProducts` por `selectSmartUpsellProducts({ products: store?.products || [], cartLines: cart.lines, complementGroups: store?.complementGroups || [], limit: 8 })`.
  - Ao finalizar pedido com sucesso em `public-checkout-view.tsx`, salvar entrada em `saveRecentReorderEntry(slug, ...)`.
  - Em `checkout-step-bag.tsx`: aplicar `HIDDEN_SCROLLBAR_X_SX` no container horizontal do "Peça também" e usar `StorefrontLazyImage` nos cards.

- [ ] **Step 3: Atualizar `public-orders-view.tsx`**
  - Quando a lista de pedidos do cliente for carregada do servidor, sincronizar os pedidos válidos (excluindo `cancelled`/`rejected`) em `syncRecentReorderEntries(slug, ...)` para que apareçam automaticamente no "Peça novamente" da home.

- [ ] **Step 4: Rodar ESLint, `tsc --noEmit` e Vitest + Commit**

Run: `./node_modules/.bin/eslint --fix src/sections/public-store/view/public-storefront-view.tsx src/sections/public-store/view/public-checkout-view.tsx src/sections/public-store/checkout/checkout-step-bag.tsx src/sections/public-store/view/public-orders-view.tsx && ./node_modules/.bin/eslint --max-warnings=0 src/sections/public-store/view/public-storefront-view.tsx src/sections/public-store/view/public-checkout-view.tsx src/sections/public-store/checkout/checkout-step-bag.tsx src/sections/public-store/view/public-orders-view.tsx && ./node_modules/.bin/tsc --noEmit && yarn vitest run src/sections/public-store/__tests__`

```bash
git add src/sections/public-store/view/public-storefront-view.tsx src/sections/public-store/view/public-checkout-view.tsx src/sections/public-store/checkout/checkout-step-bag.tsx src/sections/public-store/view/public-orders-view.tsx
git commit -m "feat(public-store): integrate product detail route, reorder/best-sellers carousels, smart upsell and fluidity optimizations"
```

---

### Task 9: Auditoria do Conselho de 4 Agentes Especialistas + Gate Final

**Files:**
- Review: todos os arquivos criados e modificados nas Tasks 1–8.

- [ ] **Step 1: Despachar os 4 Agentes Especialistas em paralelo (Análise, UX/Performance, Validação, Testes)**
  - **Agente 1 (Análise de Arquitetura):** revisar boundaries entre vitrine, produto, checkout, cache SWR e modo mesa.
  - **Agente 2 (UX, Usabilidade & Performance):** auditar scroll invisível, `StorefrontLazyImage`, `React.memo`, `useDeferredValue`, `contentVisibility`, CLS, Skeletons e acessibilidade touch.
  - **Agente 3 (Validador de Regras & Escopo):** conferir todos os critérios da spec (`🔥 O favorito!`, exclusão estrita no "Peça também", reconciliação no "Peça novamente", loja fechada vs mesa).
  - **Agente 4 (Testes & QA):** validar cobertura dos testes unitários e executar suíte completa + build check.

- [ ] **Step 2: Aplicar eventuais ajustes apontados pelo conselho**

- [ ] **Step 3: Executar Gate Final obrigatório**

Run:
```bash
./node_modules/.bin/eslint --max-warnings=0 src/routes/paths.ts src/routes/sections/public-store.tsx src/pages/public-store/product-detail.tsx src/sections/public-store/**/*.ts src/sections/public-store/**/*.tsx
./node_modules/.bin/tsc --noEmit
yarn vitest run src/sections/public-store/__tests__
```
Expected: 0 ESLint errors/warnings, 0 TypeScript errors, 100% dos testes passando.
