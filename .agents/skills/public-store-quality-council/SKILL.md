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
