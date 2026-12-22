# Design Spec — Vitrine Pública & Cardápio de Mesa: Tela Dedicada de Produto, Recompra, Carrosséis Fluidos, Cache SWR e Conselho de Qualidade

**Data:** 2026-12-22  
**Escopo:** Vitrine pública (`/p/:slug/*`), Cardápio de Mesa (`/p/:slug/mesa/:tableCode/*`), Checkout (`/p/:slug/checkout`) e governança de qualidade para o módulo `public-store`.

---

## 1. Contexto e Objetivos

A vitrine pública (`/p/:slug`) e o cardápio de mesa (`/p/:slug/mesa/:tableCode`) hoje enfrentam quatro problemas principais:
1. **Produto preso em modal:** clicar em um produto abre um `<Dialog>` embutido no monolito `PublicStorefrontView` (~2.500 linhas), impedindo URLs compartilháveis estilo Brendi (`/p/:slug/produto/:productSlug`) e inflando o estado/DOM da home.
2. **Fluidez comprometida:** qualquer atualização de estado na home (busca, carrinho, categoria, drawers) re-renderiza toda a árvore de produtos com `<Image effect="blur">` e sem isolamento por componente. Além disso, o catálogo (`public-storefront-cache.ts`) e a sacola (`public-cart-context.tsx`) são apenas em memória, causando carregamento frio e perda de sacola ao recarregar.
3. **Descoberta e recompra limitadas:** falta um bloco **"Peça novamente"** na home baseado em memória local (`localStorage`), o bloco **"Mais Pedidos"** é vertical em vez de carrossel horizontal com scroll invisível + badge `🔥 O favorito!`, e o **"Peça também"** no checkout tem barra de scroll visível e seleção ingênua.
4. **Governança contínua para Online & Mesa:** necessidade de institucionalizar 4 papéis de agentes especialistas (Análise, UX/Performance, Validação e Testes) para esta entrega e todas as evoluções futuras do cardápio online e mesa.

### Metas de Sucesso
- Navegação instantânea entre vitrine e página dedicada do produto (Online e Mesa) com preservação da posição de scroll e da sacola.
- Abertura instantânea da vitrine em visitas repetidas via cache **SWR** em `localStorage`.
- Carrosséis horizontais com scroll invisível em **"Peça novamente"**, **"Mais Pedidos"** (com `🔥 O favorito!`) e **"Peça também"** (inteligente, nunca sugerindo item já presente na sacola).
- Redução drástica de re-renders e travamentos em dispositivos móveis.
- 4 agentes especialistas registrados em `.agents/skills/` + `.cursor/rules/` e executados na implementação.

---

## 2. Arquitetura e Componentes

### 2.1 Rotas e Slug de Produto
- **Rotas novas em `src/routes/sections/public-store.tsx` e `src/routes/paths.ts`:**
  - `paths.publicStore.product(slug, productSlug)` → `/p/:slug/produto/:productSlug`
  - `paths.publicStore.tableProduct(slug, tableCode, productSlug)` → `/p/:slug/mesa/:tableCode/produto/:productSlug`
  - Página lazy `src/pages/public-store/product-detail.tsx` renderizando `PublicProductDetailView`.
- **Resolução de Slug (`src/sections/public-store/public-product-slug.ts`):**
  - `slugifyText(text: string): string`: normaliza acentos (NFD), converte para minúsculas, substitui não-alfanuméricos por `-`, remove hífens duplicados e bordas.
  - `buildProductSlug(product: Pick<PublicStorefrontProduct, 'id' | 'name'>, allProducts?: PublicStorefrontProduct[]): string`: usa `slugifyText(product.name)`. Caso exista outro produto na loja com o mesmo slug-base, acrescenta sufixo curto `-${product.id.slice(0, 6).toLowerCase()}` para garantir unicidade determinística.
  - `findProductBySlugOrId(products: PublicStorefrontProduct[], slugOrId: string): PublicStorefrontProduct | null`: tenta primeiro match exato por `product.id`, depois por `buildProductSlug(p, products)`, depois por `slugifyText(p.name)`. Garante zero links quebrados.

### 2.2 Tela Dedicada de Produto (`PublicProductDetailView`)
- **Arquivo:** `src/sections/public-store/view/public-product-detail-view.tsx`
- **Comportamento:**
  - Funciona tanto para `/p/:slug/produto/:productSlug` quanto para `/p/:slug/mesa/:tableCode/produto/:productSlug`.
  - **Header sticky:** botão voltar (`navigate(-1)` quando há histórico interno da loja, ou fallback para `paths.publicStore.root(slug)` / `paths.publicStore.table(slug, tableCode)`), título da loja (ou `Mesa X`), botão compartilhar link (Web Share API / copiar link).
  - **Banner de loja fechada:** exibido no topo quando `!isTableMode && !openStatus.isOpen`, informando horário de reabertura.
  - **Layout responsivo:**
    - Desktop (`md+`): 2 colunas (foto quadrada/4:3 com clique para Lightbox + badges à esquerda; informações, complementos e observações à direita).
    - Mobile (`xs–sm`): fluxo vertical limpo com imagem full-bleed arredondada, badges (`🔥 O favorito!` quando destaque, temperatura, combo, desconto), título, descrição, "Serve X pessoas", itens do combo, preço atual/original, `ProductComplementsSelector` (reaproveitado) e campo `Observações?`.
  - **Barra inferior fixa (`position: 'sticky', bottom: 0`):** `IncrementerButton` para quantidade + botão primário `Adicionar • R$ XX,XX` (ou `Atualizar • R$ XX,XX` + ícone remover quando produto sem complementos já está na sacola). Bloqueado quando há complementos obrigatórios incompletos ou loja fechada (fora do modo mesa).
  - **Após adicionar:** atualiza `PublicCartContext`, exibe `toast.success` e retorna à rota anterior (vitrine ou checkout se veio via query `?from=checkout`).
  - **Carregamento e Fallback:** exibe `ProductDetailSkeleton` (`<Skeleton animation="wave" />`) durante fetch frio; se produto não existir, exibe estado vazio amigável com botão "Voltar ao cardápio".
  - **SEO/OpenGraph:** atualiza `PublicStoreSeoHead` com título e imagem do produto.
  - **Limpeza na home:** remove completamente o `<Dialog>` de produto e seus estados/memoizações de `PublicStorefrontView`.

### 2.3 Scroll Horizontal Invisível Compartilhado
- Constante exportada em `src/sections/public-store/public-store-helpers.ts`:
  - `HIDDEN_SCROLLBAR_X_SX`: `overflowX: 'auto'`, `scrollbarWidth: 'none'`, `msOverflowStyle: 'none'`, `'&::-webkit-scrollbar': { display: 'none' }`, `WebkitOverflowScrolling: 'touch'`, `scrollSnapType: 'x proximity'`.
- Aplicada em:
  1. `StorefrontReorderCarousel` ("Peça novamente")
  2. `StorefrontBestSellersCarousel` ("Mais Pedidos")
  3. `CheckoutStepBag` ("Peça também")

### 2.4 Seção "Peça novamente" na Home
- **Persistência (`src/sections/public-store/public-reorder-storage.ts`):**
  - Chave: `onlineStore:recentOrders:v1:${slug}` no `localStorage`.
  - Estrutura `SavedReorderEntry`: `{ id, createdAt, items: Array<{ productId, name, qty, unitPrice, imageUrl?, complements?, notes? }>, total }`.
  - Mantém os **5 pedidos mais recentes** (deduplicados por `id` ou assinatura de itens + data próxima).
  - **Gatilhos de gravação:**
    1. Ao concluir pedido online em `PublicCheckoutView`.
    2. Ao enviar pedido de mesa em `PublicStorefrontView`.
    3. Ao carregar pedidos do servidor em `PublicOrdersView` (sincroniza até 5 pedidos recentes válidos, excluindo `cancelled`/`rejected`).
  - **Reconciliação com catálogo atual (`reconcileReorderItems`):** cruza `entry.items` com `store.products` atual; atualiza `unitPrice` (base + complementos) e `imageUrl` vigentes; filtra itens descontinuados e retorna `{ validItems, skippedCount, currentTotal }`.
- **Componente (`src/sections/public-store/storefront-reorder-carousel.tsx`, `React.memo`):**
  - Exibido na home quando `!searchQuery` e existe ao menos 1 pedido reconciliado com `validItems.length > 0`.
  - Header centralizado ou alinhado `Peça novamente`.
  - Cards horizontais (`minWidth: 280`, `maxWidth: 320`, `scrollSnapAlign: 'start'`) com:
    - Mosaico `100x100px` em **grid 2x2** com até 4 fotos dos itens (se só 1 item com foto, ocupa 100%; se sem foto, ícone neutro).
    - Lista dos 3 primeiros itens: pill de quantidade (`2x`, `1x`, etc.) + nome com `truncate`, mais `+N outros` quando houver mais de 3 itens.
    - Total recalculado em negrito (`R$ XX,XX`).
    - Botão/CTA verde **`Adicionar à sacola`** com ícone `solar:add-circle-bold`.
  - Ao clicar: soma cada item válido no `PublicCartContext`, exibe `toast.success` (informando se algum item indisponível foi pulado) com ação rápida "Ver sacola" (que abre o checkout ou o dialog de envio da mesa).

### 2.5 Carrossel "Mais Pedidos" com `🔥 O favorito!`
- **Componente (`src/sections/public-store/storefront-best-sellers-carousel.tsx`, `React.memo`):**
  - Exibido na home quando `!searchQuery` (logo abaixo de "Peça novamente" e acima das categorias).
  - Fonte de produtos: `store.products.filter((p) => p.featured)`. Se nenhum produto estiver marcado como `featured`, usa fallback para os primeiros 8 produtos ativos do catálogo.
  - Carrossel horizontal em linha única com `HIDDEN_SCROLLBAR_X_SX`, cards compactos (`width: { xs: 164, sm: 184 }`, `flexShrink: 0`, `scrollSnapAlign: 'start'`).
  - **Badge `🔥 O favorito!`:** exibida no canto superior esquerdo da imagem (`position: 'absolute', top: 8, left: 8, zIndex: 2`), estilo pill laranja translúcido (`bgcolor: 'rgba(253, 186, 116, 0.92)'`, `color: '#7C2D12'`, `fontSize: 10`, `fontWeight: 700`, `px: 1`, `py: 0.35`, `borderRadius: 1.5`) nos produtos `featured` (ou no 1º card no fallback).
  - Clicar no card navega para a página dedicada do produto.

### 2.6 "Peça também" Inteligente no Checkout
- **Motor puro (`src/sections/public-store/public-upsell-engine.ts`):**
  - Assinatura: `selectSmartUpsellProducts({ products, cartLines, complementGroups, limit = 8 }): PublicStorefrontProduct[]`
  - **Regras de filtragem (obrigatórias):**
    1. Exclui qualquer produto cujo `id` esteja em `cartLines` (nunca sugere item que já está na sacola).
    2. Exclui qualquer produto vinculado a um grupo de complementos ativo com `required === true` (pois não pode ser adicionado em 1 clique sem seleção obrigatória).
  - **Heurística de pontuação:**
    - Identifica o conjunto de categorias já presentes em `cartLines` e o preço médio dos itens na sacola (`avgCartUnitPrice`).
    - `+40` se `product.category` for diferente das categorias já na sacola (incentiva cross-sell, ex.: bebida/sobremesa/adicional).
    - `+20` se `product.featured === true`.
    - `+15` se `product.promoActive === true`.
    - `+15` se `avgCartUnitPrice > 0 && product.salePrice <= avgCartUnitPrice * 0.65` (ticket complementar/impulso).
    - Ordena por pontuação decrescente (desempate por menor preço e nome).
    - **Diversificação:** máximo de 2 produtos da mesma categoria no resultado final (se ainda sobrarem vagas, completa com os melhores restantes).
- **UI em `checkout-step-bag.tsx`:**
  - Substitui a barra de scroll visível por `HIDDEN_SCROLLBAR_X_SX`.
  - Mantém cards leves com `<img>` nativo `loading="lazy" decoding="async"`.

---

## 3. Performance, Fluidez e Cache Local SWR

### 3.1 Cache SWR em `localStorage` (`public-storefront-cache.ts` + `public-storefront-context.tsx`)
- Persiste o payload de `PublicStorefront` em `localStorage` sob a chave `onlineStore:storefrontSnapshot:v1:${slug}` com `{ savedAt: number, data: PublicStorefront }`.
- **Política SWR:**
  - `FRESH_TTL_MS = 2 * 60 * 1000` (2 min): usa snapshot sem refazer request.
  - `STALE_TTL_MS = 30 * 60 * 1000` (30 min): exibe snapshot **imediatamente** (zero skeleton/espera) e dispara `refreshStore(slug)` silenciosamente em background; quando o dado novo chega, atualiza a UI sem piscar.
  - Acima de 30 min ou sem cache: faz fetch normal exibindo Skeleton.
  - Protegido por `try/catch` (quota excedida ou Safari privado degrada graciosamente para cache em memória).

### 3.2 Sacola Persistida (`public-cart-context.tsx`)
- Sincroniza `lines` com `localStorage` usando chave escopada por rota (`/p/:slug` → `onlineStore:cart:v1:${slug}`, modo mesa → `onlineStore:cart:v1:${slug}:mesa:${tableCode}`).
- Garante que navegar para `/produto/:productSlug`, compartilhar links ou recarregar a página nunca perca a sacola.
- Limpa o storage daquele escopo ao chamar `cart.clear()`.

### 3.3 Otimizações de Renderização na Home & Mesa
1. **Decomposição & `React.memo`:** extrair `StorefrontProductCard`, `StorefrontBestSellersCarousel` e `StorefrontReorderCarousel` para evitar que alterações de busca/drawers re-renderizem cards inalterados.
2. **Busca sem travamento:** `const deferredSearchQuery = useDeferredValue(searchQuery)` alimenta o filtro/ordenação de produtos, mantendo a digitação em 60fps.
3. **Imagens leves:** criar/usar componente leve `StorefrontLazyImage` (`<img>` nativo com `loading="lazy"`, `decoding="async"`, fundo neutro e dimensões fixas) nos cards de lista/carrossel, removendo o overhead do `LazyLoadImage effect="blur"` em dezenas de cards simultâneos.
4. **Renderização sob demanda:** aplicar `contentVisibility: 'auto'` e `containIntrinsicSize: '1px 320px'` nos blocos de categoria da vitrine.
5. **Restauração de scroll:** salvar `window.scrollY` em `sessionStorage` (`onlineStore:scrollY:${pathname}`) ao clicar em um produto e restaurar ao voltar para a vitrine.

---

## 4. Conselho de 4 Agentes Especialistas (Persistente + Execução)

Para garantir qualidade contínua sempre que o projeto tocar o **cardápio online** ou o **cardápio de mesa**, criaremos:
1. **Skill persistente:** `.agents/skills/public-store-quality-council/SKILL.md`
2. **Regra Cursor auto-aplicada:** `.cursor/rules/public-store-ux-perf.mdc` com `globs: ["src/sections/public-store/**", "src/pages/public-store/**", "src/routes/sections/public-store.tsx"]`

A skill define 4 agentes especialistas obrigatórios (acionados via subagentes ou checklist estruturado antes de finalizar qualquer entrega em `public-store`):
1. **Agente 1 — Analista de Arquitetura & Fluxo:** mapeia responsabilidades, monolitos, estado redundante, rotas Online vs Mesa e contratos de dados antes de editar.
2. **Agente 2 — Especialista em UX, Usabilidade & Performance:** audita fluidez mobile, scroll invisível, CLS, `loading="lazy"`, `useDeferredValue`, `content-visibility`, SWR/`localStorage`, Skeleton loading e ergonomia touch (alvos >= 40px, barra inferior fixa).
3. **Agente 3 — Validador de Regras & Escopo:** verifica regras de negócio (loja fechada vs mesa, complementos obrigatórios, reconciliação de itens no "Peça novamente", exclusão estrita no "Peça também", i18n PT-BR, ESLint `--max-warnings=0`, `tsc --noEmit`).
4. **Agente 4 — Engenheiro de Testes & QA:** escreve e executa testes automatizados (`vitest`) para toda lógica de domínio e storage, além de validar regressões de build e rotas.

---

## 5. Plano de Testes e Verificação

- **Testes unitários (`vitest`):**
  - `src/sections/public-store/__tests__/public-product-slug.test.ts`: geração de slug, desambiguação de nomes duplicados e resolução por slug ou ID.
  - `src/sections/public-store/__tests__/public-reorder-storage.test.ts`: gravação, limite de 5 pedidos, deduplicação, reconciliação com catálogo atual (preço atualizado + skip de item removido).
  - `src/sections/public-store/__tests__/public-upsell-engine.test.ts`: exclusão de itens na sacola, exclusão de itens com complementos obrigatórios, priorização de categoria complementar e diversificação.
  - `src/sections/public-store/__tests__/public-storefront-cache.test.ts`: estender testes existentes com cobertura SWR em `localStorage` (fresh, stale + background refresh, fallback quando storage lança erro).
- **Verificação técnica obrigatória:**
  - `./node_modules/.bin/eslint --fix <arquivos>`
  - `./node_modules/.bin/eslint --max-warnings=0 <arquivos>`
  - `./node_modules/.bin/tsc --noEmit`
  - `yarn vitest run src/sections/public-store/__tests__`
