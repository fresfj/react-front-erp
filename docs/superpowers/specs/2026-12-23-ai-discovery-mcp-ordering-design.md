# Spec — Descoberta por IA (`llms.txt` / AEO) e Pedidos via Servidor MCP Remoto

**Data:** 2026-12-23  
**Escopo:** Preparar o ERP Minimals multi-tenant (`/p/:slug/*`) para descoberta orgânica por motores de busca e agentes de IA (ChatGPT Search, Gemini, Perplexity, Claude, navegadores agênticos) via `llms.txt` / `llms.md`, `sitemap.xml`, `robots.txt`, Schema.org (`Menu` + `OrderAction`) e WebMCP, além de um servidor **MCP (Model Context Protocol)** remoto stateless em Cloud Functions v2 para busca de lojas/cardápios, consulta do último pedido e geração/confirmação de pedidos com segurança (modelo híbrido: rascunho com checkout 1-clique + confirmação conversacional via OTP no WhatsApp).  
**Subsistema:** 1 de 2 (Subsistema 2 — Cartão Fidelidade Nativo Apple/Google/Samsung Wallet terá spec e plano próprios).  
**Metodologia:** Superpowers SDD.

---

## 1. Objetivo e Casos de Uso

Aumentar a descoberta orgânica e a conversão de pedidos das lojas hospedadas na plataforma permitindo que **agentes de IA e navegadores agênticos** encontrem empresas, leiam cardápios estruturados em tempo real e iniciem ou concluam pedidos com o mínimo de atrito.

### Cenários Principais
1. **Descoberta de loja e cardápio por IA/buscador:** Um usuário pergunta ao ChatGPT, Gemini ou Perplexity *"onde pedir açaí em Belém agora?"* ou *"qual o cardápio do Super Açaí?"*. O crawler/agente lê `/llms.txt`, `/p/super-acai/llms.txt`, `/sitemap.xml` ou o JSON-LD `FoodEstablishment` + `Menu` e apresenta produtos, preços atualizados, horários e link direto de pedido.
2. **Recompra conversacional via MCP (*"solicite meu último pedido no Super Açaí"*):** O agente conectado ao endpoint `/mcp` localiza a loja (`search_stores`), autentica o cliente por código OTP de 6 dígitos enviado via WhatsApp (`request_customer_otp` → `verify_customer_otp`), revalida itens e preços atuais do último pedido (`prepare_reorder_draft`) e oferece:
   - **Link 1-clique** para revisão/pagamento no checkout web (`/p/:slug/checkout?draft=<draftId>`), **ou**
   - **Confirmação direta no chat** (`confirm_order_from_draft`), inserindo o pedido real no Kanban da loja (`onlineOrders`) com notificação e PIX/status.
3. **Pedido assistido sem histórico prévio:** O agente lê o cardápio (`get_store_menu`), cota a taxa de entrega (`quote_delivery`), monta o carrinho com complementos validados (`create_order_draft`) e devolve o link de checkout 1-clique já preenchido (ou confirma via OTP se o cliente quiser concluir no chat).
4. **Agente de navegador (Chrome / WebMCP / Operator):** Ao navegar em `/p/:slug`, o agente encontra semântica clara (`aria-label`, `data-ai-action`, JSON-LD) e, quando suportado pelo navegador, tools locais registradas em `navigator.modelContext`.

---

## 2. Decisões Arquiteturais Travadas (Aprovadas)

1. **Modelo Híbrido de Autenticação e Finalização:**
   - **Draft 1-clique por padrão** (`onlineOrderDrafts/{draftId}`, TTL 2h) para qualquer agente montar carrinho e direcionar o cliente ao checkout web (`/p/:slug/checkout?draft=<draftId>`).
   - **OTP via WhatsApp (Evolution API)** para liberar leitura de PII/histórico (`get_customer_last_orders`, `prepare_reorder_draft`) e permitir confirmação direta no chat (`confirm_order_from_draft`), sem jamais expor endereço ou histórico apenas por número de telefone.
   - Se a loja não tiver WhatsApp conectado, `request_customer_otp` retorna código estruturado `whatsapp_not_configured` instruindo o agente a seguir pelo checkout web 1-clique.
2. **Roteamento de Domínio via AWS Amplify Rewrite (200 Reverse Proxy):**
   - O front permanece Vite SPA no AWS Amplify; regras de Rewrite `200` (antes da regra SPA `/<*> → /index.html`) roteiam `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/.well-known/mcp/server-card.json`, `/p/<slug>/llms.txt`, `/p/<slug>/llms.md`, `/s/<slug>` e `/mcp` para Cloud Functions v2.
3. **Governança Multi-Tenant (Opt-out Granular):**
   - Ativo por padrão para toda loja com `onlineStore.enabled === true`, com dois controles independentes em `onlineStore`:
     - `aiDiscoveryEnabled` (default `true`): controla exposição em `/llms.txt`, `/llms-full.txt`, `/sitemap.xml` e `search_stores`.
     - `mcpOrderingEnabled` (default `true`): controla permissão para confirmação direta de pedido via `confirm_order_from_draft` (a criação de rascunho/link web permanece disponível se `aiDiscoveryEnabled !== false`).
4. **Otimização de Cota Cloud Run (`us-central1`) e Leituras Firestore:**
   - **1 único container HTTP novo (`aiGatewayHttp`)** atende todos os endpoints públicos de AEO/Discovery (`GET`) e o servidor MCP Streamable HTTP (`POST /mcp`), reduzindo cold starts e preservando cota de CPU.
   - A nova callable `getOnlineOrderDraft` (hidratação do checkout `?draft=`) é registrada como ação dentro do router consolidado **`erpActions`** (`functions/index.js`) — zero novo container callable.
   - **`publicStoreIndex/{slug}` enriquecido** armazena metadados enxutos de descoberta, garantindo que `/llms.txt`, `/sitemap.xml` e `search_stores` façam **1 única leitura de coleção** (sem N+1 em `enterprises/*/products`).

---

## 3. Arquitetura de Componentes

### 3.1 Backend (`functions/`)

```text
functions/
├── online-orders-domain.js          # Helpers compartilhados extraídos de online-orders.js
├── online-orders.js                 # Callables existentes + atualização do publicStoreIndex enriquecido
├── ai-discovery/
│   ├── discovery-domain.js          # Funções puras: llms.txt, llms-full.txt, store llms.md, sitemap.xml, JSON-LD, server-card
│   ├── discovery-domain.test.cjs    # Testes unitários (node --test)
│   └── discovery-service.js         # Leituras Firestore + montagem das respostas HTTP com Cache-Control
├── mcp/
│   ├── mcp-protocol.js              # Router stateless JSON-RPC 2.0 Streamable HTTP (initialize, tools/*, resources/*, ping)
│   ├── mcp-protocol.test.cjs        # Testes unitários do protocolo
│   ├── mcp-auth-otp.js              # OTP SHA-256, rate limit, envio WhatsApp e validação de sessão temporária
│   ├── mcp-auth-otp.test.cjs        # Testes unitários de OTP, expiração, tentativas e escopo
│   ├── order-drafts.js              # Criação/leitura de onlineOrderDrafts, revalidação de recompra e confirmação idempotente
│   ├── order-drafts.test.cjs        # Testes unitários de recompra e idempotência
│   └── mcp-tools.js                 # Definição JSON Schema + execução das 10 tools MCP
└── ai-gateway.js                    # Entrypoint HTTP único (aiGatewayHttp) unindo ai-discovery + mcp
```

### 3.2 Extração Cirúrgica em `functions/online-orders-domain.js`
Para eliminar duplicação de regras de negócio entre `placeOnlineOrder` (web) e o servidor MCP, os seguintes blocos de `functions/online-orders.js` passam a ser exportados/reutilizados:
- `loadStoreContextBySlug(slug)` — resolve `publicStoreIndex/{slug}`, carrega empresa, `onlineStore`, status `isOpen` e `closedReason`.
- `loadPublicCatalog(enterpriseId, store)` — carrega `products`, `productCategories`, `complementGroups`, calcula preços efetivos (`computeEffectiveProductPrice`) e disponibilidade por horário da categoria.
- `resolveDeliveryQuoteServer(area, fallbackFee, addrFields)` — cotação de frete (fixo, raio Haversine ou bairro).
- `validateAndBuildOrderItems(enterpriseId, rawItems, activeComplementGroups)` — valida produto ativo/online, complementos obrigatórios/limites e calcula subtotal.
- `createOnlineOrderDocument(params)` — persiste `enterprises/{enterpriseId}/onlineOrders`, incrementa `storefrontAnalyticsDaily` (não-bloqueante) e dispara eventos WhatsApp.

### 3.3 Roteamento no AWS Amplify (`Rewrites and redirects`)
Configurar no console do AWS Amplify **acima** da regra catch-all `/<*> → /index.html` (substituindo `<BASE_FN>` por `https://us-central1-checkout-shop-b5bb3.cloudfunctions.net`):

```json
[
  { "source": "/robots.txt", "target": "<BASE_FN>/aiGatewayHttp/robots.txt", "status": "200" },
  { "source": "/llms.txt", "target": "<BASE_FN>/aiGatewayHttp/llms.txt", "status": "200" },
  { "source": "/llms-full.txt", "target": "<BASE_FN>/aiGatewayHttp/llms-full.txt", "status": "200" },
  { "source": "/sitemap.xml", "target": "<BASE_FN>/aiGatewayHttp/sitemap.xml", "status": "200" },
  { "source": "/.well-known/mcp/server-card.json", "target": "<BASE_FN>/aiGatewayHttp/mcp-server-card.json", "status": "200" },
  { "source": "/p/<slug>/llms.txt", "target": "<BASE_FN>/aiGatewayHttp/stores/<slug>/llms.txt", "status": "200" },
  { "source": "/p/<slug>/llms.md", "target": "<BASE_FN>/aiGatewayHttp/stores/<slug>/llms.txt", "status": "200" },
  { "source": "/s/<slug>", "target": "<BASE_FN>/publicStoreShareMeta?slug=<slug>&target=https://<DOMINIO_PUBLICO>", "status": "200" },
  { "source": "/mcp", "target": "<BASE_FN>/aiGatewayHttp/mcp", "status": "200" },
  { "source": "</^[^.]+$|\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp|xml|md)$)([^.]+$)/>", "target": "/index.html", "status": "200" }
]
```

*Nota:* A variável de ambiente `PUBLIC_STOREFRONT_BASE_URL` (já prevista em `functions/.env.example`) define o domínio canônico (`https://...`) usado em todos os links gerados no `llms.txt`, `sitemap.xml`, `server-card.json` e `checkoutUrl`.

---

## 4. Modelo de Dados e Firestore Rules

### 4.1 `publicStoreIndex/{slug}` (Enriquecido)
Mantém compatibilidade total com os campos existentes e adiciona resumo de descoberta atualizado em `upsertOnlineStoreConfig` (e em um helper `refreshPublicStoreIndexSummary` chamado quando o lojista salva configurações ou publica o catálogo):

```ts
type PublicStoreIndexDoc = {
  enterpriseId: string;
  slug: string;
  enabled: boolean;
  aiDiscoveryEnabled: boolean;      // default true quando ausente
  mcpOrderingEnabled: boolean;      // default true quando ausente
  storeName: string;
  storeNameNormalized: string;      // sem acento, lowercase (para busca)
  description?: string;
  city?: string;
  cityNormalized?: string;
  state?: string;
  neighborhood?: string;
  categories: string[];             // até 12 categorias ativas
  topProducts: Array<{
    name: string;
    price: number;
    category?: string;
  }>;                               // até 10 destaques/itens
  acceptDelivery: boolean;
  acceptPickup: boolean;
  minOrderAmount: number;
  deliveryFeeFrom: number;
  logoUrl?: string;
  updatedAt: string;                // ISO
};
```

### 4.2 `onlineOrderDrafts/{draftId}` (Server-only, TTL 2h)
```ts
type OnlineOrderDraftDoc = {
  draftId: string;
  enterpriseId: string;
  slug: string;
  status: 'pending' | 'confirmed' | 'expired';
  source: 'mcp_agent';
  originOrderId?: string;           // preenchido quando vem de prepare_reorder_draft
  sessionPhoneDigits?: string;      // telefone verificado por OTP (se autenticado)
  deliveryType: 'delivery' | 'pickup';
  paymentMethod?: 'cash' | 'pix' | 'debit_card' | 'credit_card';
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  customerAddressFields?: {
    cep?: string;
    street?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
    reference?: string;
    lat?: number;
    lng?: number;
  };
  notes?: string;
  items: Array<{
    productId: string;
    name: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
    notes?: string;
    complements?: Array<{
      groupId: string;
      groupName: string;
      optionId: string;
      optionName: string;
      qty: number;
      unitPrice: number;
    }>;
  }>;
  warnings: string[];               // ex.: "Item X indisponível", "Preço de Y alterado de R$ 18 para R$ 20"
  subtotal: number;
  deliveryFee: number;
  total: number;
  confirmedOrderId?: string;
  confirmedOrderCode?: string;
  createdAt: string;                // ISO
  expiresAt: FirebaseFirestore.Timestamp; // +2h (compatível com Firestore TTL policy)
};
```

### 4.3 `mcpOtpChallenges/{challengeId}` (Server-only, TTL 5 min)
```ts
type McpOtpChallengeDoc = {
  enterpriseId: string;
  slug: string;
  phoneDigits: string;
  codeHash: string;                 // SHA-256(code + salt) — nunca código em texto puro
  salt: string;
  attempts: number;                 // máx. 5
  used: boolean;
  createdAt: string;
  expiresAt: FirebaseFirestore.Timestamp; // +5 min
};
```

### 4.4 `mcpCustomerSessions/{tokenHash}` (Server-only, TTL 30 min)
```ts
type McpCustomerSessionDoc = {
  enterpriseId: string;
  slug: string;
  phoneDigits: string;
  customerName?: string;
  createdAt: string;
  expiresAt: FirebaseFirestore.Timestamp; // +30 min
};
```

### 4.5 `mcpRateLimits/{key}` (Server-only)
Chave `{scope}:{hash}` (ex.: `otp_phone:<sha256>` ou `mcp_ip:<sha256>`), armazenando `{ count, windowStartedAt, expiresAt }`.

### 4.6 Regras em `firestore.rules`
Adicionar bloqueio explícito server-only para as 4 coleções técnicas (acessíveis exclusivamente via Admin SDK nas Cloud Functions):
```text
match /onlineOrderDrafts/{id} { allow read, write: if false; }
match /mcpOtpChallenges/{id} { allow read, write: if false; }
match /mcpCustomerSessions/{id} { allow read, write: if false; }
match /mcpRateLimits/{id} { allow read, write: if false; }
```
*Política de limpeza:* Ativar Firestore TTL no campo `expiresAt` para as 4 coleções (e sempre validar `expiresAt.toMillis() > Date.now()` em código antes de usar qualquer documento).

---

## 5. Camada de Descoberta IA / AEO (`ai-discovery`)

### 5.1 Endpoints Públicos (`GET` em `aiGatewayHttp`)
Todos retornam `Cache-Control: public, max-age=180, s-maxage=300` e `X-Content-Type-Options: nosniff`.

1. **`GET /llms.txt`** (`text/markdown; charset=utf-8`):
   - H1 com o nome da rede/plataforma e resumo conciso.
   - Bloco `## Agentes IA & MCP`: URL do endpoint `POST <origin>/mcp`, link para `<origin>/.well-known/mcp/server-card.json` e instruções curtas das tools (`search_stores`, `get_store_menu`, `prepare_reorder_draft`, `create_order_draft`).
   - Bloco `## Lojas Disponíveis`: lista somente lojas com `enabled === true && aiDiscoveryEnabled !== false`, trazendo nome, cidade/UF, categorias, modalidades, link para o cardápio Markdown (`/p/:slug/llms.txt`) e link da vitrine (`/p/:slug`).
2. **`GET /p/:slug/llms.txt`** (alias `/p/:slug/llms.md`, `text/markdown; charset=utf-8`):
   - Se a loja não existir, estiver desativada ou tiver `aiDiscoveryEnabled === false`: retorna `404`.
   - Estrutura padronizada:
     - **Cabeçalho da loja:** nome, descrição, endereço/cidade, status em tempo real (`Aberta agora` ou `Fechada no momento` + horários de funcionamento), tempo médio, pedido mínimo, entrega/retirada, formas de pagamento (PIX, cartão, dinheiro) e resumo do programa de fidelidade (se `loyalty.enabled`).
     - **Cardápio por categoria** (respeitando `categoryOrder` e disponibilidade no horário atual): nome do item, `productId`, preço atual (indicando preço original quando em promoção), descrição, quantidade de pessoas (`servesCount`), itens de combo e **grupos de complementos vinculados** (com regra `min..max` e preço de cada opção).
     - **Instruções de pedido para agentes:** exemplo explícito de como usar `/mcp` (`create_order_draft` / `prepare_reorder_draft`) e link web direto com atribuição (`?utm_source=ai_agent&utm_medium=llms_txt`).
3. **`GET /llms-full.txt`** (`text/markdown; charset=utf-8`):
   - Consolidação compacta das lojas ativas (`aiDiscoveryEnabled !== false`) com descrição, cidade, modalidades, até 10 itens principais (`topProducts`) e link para o `llms.txt` completo de cada loja (teto seguro de 100 lojas para manter resposta rápida em 256MiB).
4. **`GET /sitemap.xml`** (`application/xml; charset=utf-8`):
   - Lista `/p/:slug`, `/s/:slug` e `/p/:slug/llms.txt` para cada loja ativa com `aiDiscoveryEnabled !== false`, com `<lastmod>` baseado em `updatedAt`.
5. **`GET /.well-known/mcp/server-card.json`** (`application/json; charset=utf-8`):
   - Metadados públicos de descoberta do servidor MCP (nome, versão, `transport: "streamable-http"`, `endpoint: "<origin>/mcp"`, lista resumida de capacidades e link para `/llms.txt`).

### 5.2 `GET /robots.txt` (Dinâmico via `aiGatewayHttp` + fallback estático `public/robots.txt`)
Servido dinamicamente por `aiGatewayHttp/robots.txt` usando `PUBLIC_STOREFRONT_BASE_URL` (para injetar a URL real do `Sitemap:` sem domínio hardcoded) e acompanhado de um `public/robots.txt` estático com as mesmas diretivas `Allow`/`Disallow` (sem linha `Sitemap` fixa) como fallback em ambiente local:
```txt
User-agent: *
Allow: /p/
Allow: /s/
Allow: /llms.txt
Allow: /llms-full.txt
Allow: /sitemap.xml
Disallow: /dashboard/
Disallow: /auth/

User-agent: OAI-SearchBot
Allow: /

User-agent: GPTBot
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

Sitemap: <PUBLIC_STOREFRONT_BASE_URL>/sitemap.xml
```

### 5.3 Evolução de Schema.org e Navegador Agêntico
- **`PublicStoreSeoHead`** (`src/sections/public-store/public-store-seo-head.tsx`) e **`publicStoreShareMeta`** (`functions/online-orders.js`):
  - Enriquecer `@type: FoodEstablishment` com `hasMenu` (`@type: Menu` → `hasMenuSection` por categoria → `MenuItem` com `offers`), `servesCuisine` (derivado das categorias) e `potentialAction` (`@type: OrderAction` com `target.urlTemplate: "<origin>/p/<slug>?utm_source=search_action"`).
  - Adicionar `<link rel="alternate" type="text/markdown" href="/p/:slug/llms.txt" title="Cardápio estruturado para IA" />`.
- **Página de Produto (`/p/:slug/produto/:productSlug`)**: adicionar JSON-LD `@type: Product` com `Offer` (`priceCurrency: "BRL"`, `price`, `availability`).
- **WebMCP (`src/sections/public-store/use-storefront-webmcp.ts`)**: hook defensivo que, quando `typeof navigator !== 'undefined' && 'modelContext' in navigator`, registra tools locais da aba (`list_menu_items`, `add_to_cart`, `open_checkout`) e faz cleanup no unmount; é no-op seguro nos demais navegadores.
- **Atributos semânticos na vitrine**: `aria-label` e `data-ai-action` nos controles críticos (busca, card do produto, adicionar à sacola, abrir checkout, confirmar pedido).

---

## 6. Servidor MCP Remoto (`POST /mcp`)

### 6.1 Protocolo (Streamable HTTP JSON-RPC 2.0 Stateless)
- Aceita `POST /mcp` com `Content-Type: application/json` (e `OPTIONS` para CORS).
- Métodos JSON-RPC suportados:
  - `initialize` → retorna `protocolVersion: "2025-03-26"`, `serverInfo: { name: "erp-minimals-storefront-mcp", version: "1.0.0" }`, `capabilities: { tools: {}, resources: {} }`.
  - `notifications/initialized` → `202 Accepted`.
  - `ping` → `{}`.
  - `tools/list` → lista as 10 tools com JSON Schema estrito.
  - `tools/call` → valida argumentos, executa handler, retorna `{ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError?: boolean }`.
  - `resources/list` e `resources/read` → expõe `stores://directory` e template `store://{slug}/llms.txt`.
- Stateless por design: nenhuma sessão fica em memória do processo Node, garantindo funcionamento correto com auto-scaling do Cloud Functions v2.

### 6.2 Catálogo de Tools MCP

| # | Tool | Auth | Descrição e Comportamento |
|---|------|------|---------------------------|
| 1 | `search_stores` | Pública | Busca em `publicStoreIndex` por `query`, `city`, `category` (`limit` máx. 20). Retorna `slug`, `storeName`, `city`, `categories`, `topProducts`, `storeUrl`, `llmsUrl`. |
| 2 | `get_store_menu` | Pública | Carrega vitrine completa da loja (`slug`), filtrável por `category` ou `search`. Retorna status `isOpen`, horários, modalidades, formas de pagamento, fidelidade, produtos com `productId`/preço efetivo e grupos de complementos. |
| 3 | `quote_delivery` | Pública | Recebe `slug`, `deliveryType`, `neighborhood?`, `city?`, `lat?`, `lng?` e retorna `{ deliverable, fee, distanceKm?, estimatedMinutes, reason? }`. |
| 4 | `request_customer_otp` | Pública (rate-limited) | Recebe `slug`, `customerPhone`. Valida rate limit (máx. 3/15 min por telefone), gera código de 6 dígitos (salvo como SHA-256 em `mcpOtpChallenges`, TTL 5 min) e envia via WhatsApp da loja (Evolution API). Retorna `{ challengeId, expiresInSeconds: 300, channel: "whatsapp" }`. |
| 5 | `verify_customer_otp` | Pública | Recebe `challengeId`, `code`. Incrementa `attempts` (máx. 5), valida hash com `crypto.timingSafeEqual`, marca `used: true` e cria `mcpCustomerSessions/{tokenHash}` (TTL 30 min). Retorna `{ sessionToken, expiresInSeconds: 1800, customerName? }`. |
| 6 | `get_customer_last_orders` | `sessionToken` | Lista até `limit` (padrão 5, máx. 10) últimos pedidos não cancelados daquele telefone naquela loja, com itens, complementos, total, modalidade e endereço resumido. |
| 7 | `prepare_reorder_draft` | `sessionToken` | Carrega o último pedido (ou `orderId` informado), **revalida cada item e complemento contra o catálogo vivo** (recalcula preços, descarta itens indisponíveis gerando `warnings[]`), recalcula frete, salva `onlineOrderDrafts/{draftId}` e retorna resumo + `warnings[]` + `checkoutUrl` + `canConfirmDirectly`. |
| 8 | `create_order_draft` | Pública (ou `sessionToken`) | Valida itens/complementos/entrega contra o catálogo vivo, cria `onlineOrderDrafts/{draftId}` (TTL 2h) e retorna resumo, totais, `checkoutUrl` (`/p/:slug/checkout?draft=<id>&utm_source=ai_agent&utm_medium=mcp`) e `canConfirmDirectly`. |
| 9 | `confirm_order_from_draft` | `sessionToken` | Exige `sessionToken` válido escopado à mesma loja (`draft.enterpriseId === session.enterpriseId`; se `draft.sessionPhoneDigits` existir, deve coincidir com `session.phoneDigits`), `mcpOrderingEnabled !== false`, loja aberta e `draft.status === 'pending'`. Executa **Firestore Transaction** mudando `draft.status` para `'confirmed'` (idempotente), cria o pedido real em `enterprises/{id}/onlineOrders` com `orderSource: 'mcp_agent'` e retorna `{ orderId, code, total, statusUrl, pixPayload? }`. |
| 10 | `get_order_status` | `sessionToken` ou `(orderId + customerPhone)` | Valida `sessionToken` (mesma loja/telefone do pedido) **ou** correspondência exata do `customerPhone` informado (mesmo contrato já usado em `getPublicOrderStatus`). Retorna status ao vivo (`pending`, `preparing`, `ready`, `out_for_delivery`, `delivered`, `rejected`, `cancelled`), código do pedido e previsão. |

### 6.3 Erros Semânticos Padronizados
Todas as tools devolvem erros estruturados (`{ errorCode, message, suggestedAction }`) para o agente orientar o usuário sem inventar informações:
- `store_not_found`, `store_closed`, `ai_discovery_disabled`, `mcp_ordering_disabled`
- `out_of_delivery_area`, `below_min_order`, `product_unavailable`, `invalid_complements`
- `whatsapp_not_configured` (sugere `checkoutUrl` 1-clique)
- `otp_rate_limited`, `otp_invalid`, `otp_expired`, `otp_max_attempts`, `session_invalid_or_expired`
- `draft_not_found`, `draft_expired`, `draft_already_confirmed` (neste caso devolve `confirmedOrderId` e `statusUrl` existentes).

---

## 7. Integração Frontend, Painel da Loja e Analytics

### 7.1 Checkout 1-Clique (`?draft=<draftId>`)
- **Action no `erpActions`**: `getOnlineOrderDraft({ slug, draftId })` — retorna o rascunho se existir, pertencer ao `slug`, estiver `pending` e não expirado. Omite qualquer campo interno sensível; se o draft foi criado sem OTP, não expõe dados salvos de terceiros.
- **`src/sections/public-store/view/public-checkout-view.tsx`**:
  - Detecta `?draft=<draftId>` na URL, exibe `<Skeleton animation="wave" />` enquanto carrega, hidrata `PublicCartContext` (itens + complementos + observações) e pré-preenche modalidade, nome, telefone e endereço quando presentes no draft.
  - Exibe banner informativo *"Pedido pré-montado pelo Assistente IA — revise antes de confirmar"* e renderiza eventuais `warnings[]` (ex.: alteração de preço ou item removido na recompra).
  - Ao confirmar o pedido no checkout web, envia `draftId` opcional em `placeOnlineOrder` para marcar o draft como `confirmed` (evitando reuso acidental) e grava `utm_source` / `utm_medium` no pedido.

### 7.2 Painel de Configuração da Loja (`account-online-store-form.tsx`)
- Novo `Card` colapsável (padrão Minimals `CardHeader` + `Collapse` + `Divider` + `Stack`): **"Descoberta por IA & Pedidos via Agentes (MCP)"**:
  - `Field.Switch` **`aiDiscoveryEnabled`** (default `true`): *"Permitir indexação por buscadores e IAs (`llms.txt`, `sitemap.xml` e busca de lojas)"*.
  - `Field.Switch` **`mcpOrderingEnabled`** (default `true`): *"Permitir confirmação de pedidos via agentes IA (MCP com validação OTP no WhatsApp)"*.
  - Bloco de links prontos com botão copiar:
    - Cardápio para IA: `<origin>/p/<slug>/llms.txt` (com botão "Abrir preview")
    - Endpoint MCP da plataforma: `<origin>/mcp`
- Traduções obrigatórias adicionadas em `src/locales/langs/{pt,en,es}/common.json`.

### 7.3 Kanban de Pedidos Online & Analytics
- `onlineOrders` aceita `orderSource: 'mcp_agent'` além dos valores atuais (`'web'`, `'waiter'`).
- No Kanban de Pedidos Online, pedidos com `orderSource === 'mcp_agent'` exibem um `<Label color="info" variant="soft">Agente IA</Label>` no card.
- `placeOnlineOrder` / `confirm_order_from_draft` gravam `utm: { source: 'ai_agent', medium: 'mcp' }` quando originados via MCP, alimentando automaticamente o **Card de Atribuição UTM** em `/dashboard/sales-finance` e o funil em `/dashboard/menu-analytics`.

---

## 8. Segurança, Privacidade e Limites

1. **Zero vazamento de PII por telefone:** `get_customer_last_orders` e `prepare_reorder_draft` rejeitam qualquer chamada sem `sessionToken` válido originado de OTP verificado. `sessionToken` é armazenado apenas como hash SHA-256 no Firestore e tem validade máxima de 30 minutos, restrito ao par `(enterpriseId, phoneDigits)`.
2. **Proteção anti-spam de WhatsApp:** `request_customer_otp` aplica rate limit de no máximo 3 envios em 15 minutos por `(enterpriseId, phoneDigits)` e 10 envios em 15 minutos por IP.
3. **Idempotência de pedidos:** `confirm_order_from_draft` usa Firestore Transaction checando `draft.status === 'pending'`; chamadas duplicadas do LLM retornam o pedido já criado (`draft_already_confirmed`) sem duplicar cobrança ou ticket no Kanban.
4. **Validação estrita server-side:** preços, promoções, disponibilidade de categoria por horário, complementos obrigatórios, área de entrega e pedido mínimo são sempre recalculados no servidor a partir do Firestore (nunca confiando em preços enviados pelo agente).
5. **Escopo fora desta V1 (YAGNI):**
   - OAuth 2.1 Dynamic Client Registration (Fase 2 futura, compatível com o mesmo endpoint `/mcp`).
   - Cartão Fidelidade nativo Apple Wallet / Google Wallet / Samsung Wallet (Subsistema 2 — spec dedicada em seguida).

---

## 9. Estratégia de Testes e Critérios de Aceitação

### 9.1 Testes Automatizados
- **Backend (`node --test` em `functions/`):**
  - `functions/ai-discovery/discovery-domain.test.cjs`: geração de `/llms.txt`, `/llms-full.txt`, `/p/:slug/llms.txt` (incluindo promoções, combos e complementos), filtro de `aiDiscoveryEnabled === false`, escape XML do `sitemap.xml`, JSON-LD `Menu` + `OrderAction`.
  - `functions/mcp/mcp-protocol.test.cjs`: handshake `initialize`, `tools/list`, `resources/list`, `resources/read`, tratamento de erro JSON-RPC (`-32601`, `-32602`).
  - `functions/mcp/mcp-auth-otp.test.cjs`: hash SHA-256 do OTP, expiração, limite de 5 tentativas, rate limit por telefone, isolamento de sessão por loja/telefone.
  - `functions/mcp/order-drafts.test.cjs`: revalidação de recompra (item pausado, preço alterado, complemento removido) e garantia de idempotência na confirmação.
- **Frontend (`vitest`):**
  - `src/sections/public-store/__tests__/public-order-draft.test.ts`: mapeamento do draft recebido para itens do carrinho + warnings.
  - `src/sections/public-store/__tests__/public-store-seo.test.ts`: estrutura JSON-LD `FoodEstablishment` + `Menu` + `OrderAction` e `@type: Product`.
  - `src/sections/public-store/__tests__/use-storefront-webmcp.test.ts`: registro condicional quando `navigator.modelContext` existe e no-op seguro quando ausente.

### 9.2 Gates de Entrega
- `./node_modules/.bin/eslint --max-warnings=0 <arquivos_alterados>`
- `./node_modules/.bin/tsc --noEmit`
- `yarn vitest run`
- `node --test functions/ai-discovery/*.test.cjs functions/mcp/*.test.cjs`
- `yarn check:amplify` (com build completo caso `package.json` ou `amplify.yml` sejam alterados)
- Deploy de `firestore.rules` somente via este repositório: `firebase deploy --only firestore:rules --project checkout-shop-b5bb3`.
