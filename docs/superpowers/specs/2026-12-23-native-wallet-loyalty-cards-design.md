# Spec — Cartão Fidelidade Nativo (Apple Wallet `.pkpass` & Google Wallet API) + Ledger Omnichannel

**Data:** 2026-12-23  
**Escopo:** Evolução do programa de fidelidade existente (`onlineStore.loyalty`) para um **ledger server-side omnichannel** (Online/MCP + PDV Balcão via QR Code assinado) integrado à emissão nativa de cartões de fidelidade na **Apple Wallet** (`.pkpass` assinado com `node-forge` + PassKit Web Service + APNs HTTP/2) e **Google Wallet** (`LoyaltyClass` / `LoyaltyObject` REST API + link RS256 — atendendo Android e Samsung Galaxy), com alertas nativos na tela de bloqueio (transacionais, geofence por proximidade e campanhas promocionais com anti-spam) e interface `WalletProvider` pronta para extensão futura à Samsung Wallet Partner API.  
**Subsistema:** 2 de 2 (complementa `docs/superpowers/specs/2026-12-23-ai-discovery-mcp-ordering-design.md`).  
**Metodologia:** Superpowers SDD.

---

## 1. Objetivo e Proposta de Valor

Transformar o programa de fidelidade da vitrine web em um **cartão nativo residente na carteira do celular do cliente** (Apple Wallet no iPhone e Google Wallet no Android/Samsung), eliminando a necessidade de instalar aplicativo próprio da loja e elevando recorrência e conversão por meio de:

1. **Presença permanente no celular:** o cliente adiciona o cartão em 1 toque (na conta da vitrine `/p/:slug`, na tela de pedido confirmado ou via link no WhatsApp).
2. **Atualização em tempo real + Alertas na tela de bloqueio:** a cada pedido online/MCP ou compra no PDV balcão (lendo o QR Code do cartão), selos, pontos e recompensas atualizam automaticamente no celular e exibem notificação nativa.
3. **Geofence (proximidade da loja):** quando o cliente passa perto das coordenadas da loja (`deliveryArea.originLat/Lng`), o sistema operacional destaca o cartão na tela de bloqueio.
4. **Campanhas push promocionais do lojista:** envio segmentado de alertas na carteira com trava anti-spam (máx. 1 campanha/24h por loja).
5. **Modelo SaaS sem mensalidade por cartão:** 1 conta Apple Developer + 1 conta Google Wallet Issuer no nível da plataforma atendem 100% dos lojistas com marca, logo, cores e regras próprias.

---

## 2. Decisões Arquiteturais Travadas (Aprovadas)

1. **Cobertura de Carteiras (V1):**
   - **Apple Wallet** (`.pkpass` + PassKit Web Service + APNs HTTP/2) e **Google Wallet** (`LoyaltyClass`/`LoyaltyObject` + JWT RS256, cobrindo Android e dispositivos Samsung Galaxy).
   - **Samsung Wallet Partner API** prevista via interface extensível `WalletProvider` para Fase 2 (evitando travar a V1 na homologação por parceiro/região da Samsung).
2. **Motor Nativo Próprio em Cloud Functions v2 (zero provedor intermediário pago):**
   - Assinatura PKCS#7 do `.pkpass` usando **`node-forge`** (já instalado em `functions/package.json`) + `yazl` (compactação ZIP leve, pura em JS).
   - Push APNs usando módulo nativo **`node:http2`** do Node 22.
   - Integração Google Wallet via REST API oficial (autenticada por JWT OAuth2 com `node-forge`/WebCrypto usando Service Account).
3. **Ledger Omnichannel (Online/MCP + PDV Balcão):**
   - Fonte única de verdade server-side em `enterprises/{enterpriseId}/loyaltyCards/{phoneDigits}` + extrato auditável `loyaltyLedger/{entryId}` com idempotência por `sourceId` (`orderId` ou `saleId`).
   - Acúmulo e resgate suportados tanto no checkout online quanto no PDV balcão (via leitura de QR Code assinado por HMAC-SHA256 ou telefone).
4. **Alertas Completos na V1:**
   - Transacionais automáticos (novo selo/pontos, recompensa desbloqueada, resgate confirmado), geofence (`locations` / `originLat, originLng`) e campanhas promocionais manuais do lojista (máx. 1/24h por loja).
5. **Consolidação de Containers Cloud Run (`us-central1`):**
   - **1 container HTTP único (`walletGatewayHttp`)** atende o Apple PassKit Web Service (`/wallet/apple/v1/...`) e download/redirecionamento de passes (`/wallet/passes/...`).
   - Operações autenticadas do ERP/PDV/vitrine (`issueCustomerWalletPass`, `getCustomerLoyaltyCard`, `lookupLoyaltyCard`, `recordPosLoyaltyTransaction`, `sendWalletCampaign`, `savePlatformWalletSecrets`, `testPlatformWalletSecrets`) registradas no router consolidado **`erpActions`** (`functions/index.js`).

---

## 3. Arquitetura de Componentes

### 3.1 Backend (`functions/wallet/`)

```text
functions/wallet/
├── loyalty-ledger.js                # Regras puras + transações Firestore (earn, redeem, reversal, backfill, HMAC QR)
├── loyalty-ledger.test.cjs          # Testes unitários do ledger, ciclos, idempotência e HMAC
├── wallet-provider.js               # Interface WalletProvider + orquestrador multi-provedor + sync não-bloqueante
├── apple-pass-builder.js            # Montagem de pass.json (storeCard), manifest.json SHA-1, PKCS#7 (node-forge) e ZIP .pkpass
├── apple-pass-builder.test.cjs      # Testes unitários do builder e assinatura PKCS#7 sintética
├── apple-apns-client.js             # Cliente APNs HTTP/2 nativo (node:http2) para push silencioso de atualização
├── apple-wallet-provider.js         # Implementação WalletProvider para Apple Wallet
├── passkit-webservice.js            # Os 5 endpoints oficiais Apple PassKit Web Service
├── passkit-webservice.test.cjs      # Testes unitários dos 5 endpoints e autenticação ApplePass
├── google-wallet-provider.js        # Implementação WalletProvider (OAuth2, LoyaltyClass, LoyaltyObject, JWT Save, addMessage)
├── google-wallet-provider.test.cjs  # Testes unitários de payloads, RS256 JWT e anti-spam
├── wallet-secrets.js                # Leitura/validação segura de platformSecrets/wallet (Admin SDK)
├── wallet-campaigns.js              # Segmentação, trava 1x/24h e disparo em lotes (batch 20)
└── wallet-gateway.js                # Entrypoint HTTP (walletGatewayHttp) + handlers para erpActions
```

### 3.2 Roteamento no AWS Amplify
Adicionar **1 única regra** no console Amplify (**Rewrites and redirects**, acima do catch-all SPA `/<*> → /index.html`):

```json
{
  "source": "/wallet/<*>",
  "target": "https://us-central1-checkout-shop-b5bb3.cloudfunctions.net/walletGatewayHttp/wallet/<*>",
  "status": "200"
}
```

Todas as URLs embutidas no `.pkpass` (`webServiceURL: "<PUBLIC_STOREFRONT_BASE_URL>/wallet/apple"`) e os links enviados ao cliente apontam para o domínio canônico da plataforma (`PUBLIC_STOREFRONT_BASE_URL`).

---

## 4. Modelo de Dados e Firestore Rules

### 4.1 `enterprises/{enterpriseId}/loyaltyCards/{phoneDigits}`
Documento único por cliente (`phoneDigits` normalizado DDD + 9 dígitos, sem prefixo `55`):

```ts
export type LoyaltyCardDoc = {
  phoneDigits: string;
  customerName: string;
  customerId?: string;
  cardCode: string;                 // ex.: "FID-8K4P-2910"
  stampsCount: number;              // 0..(stampsGoal - 1) no ciclo atual
  pointsBalance: number;            // pontos acumulados
  totalOrdersCount: number;         // pedidos/vendas elegíveis contabilizados
  totalEligibleSpent: number;       // soma R$ elegível
  completedCycles: number;          // ciclos completos na história
  rewardsAvailable: number;         // recompensas prontas para resgate (>= 0)
  rewardsRedeemedCount: number;     // total de resgates já feitos
  lastAlertMessage?: string;        // exibido no changeMessage (Apple) / última msg
  lastAlertAt?: string;             // ISO
  appleSerialNumber: string;        // ex.: "<enterpriseId>_<phoneDigits>"
  appleAuthTokenHash: string;       // SHA-256 do token usado no Authorization: ApplePass
  appleAuthTokenEnc?: string;       // cifrado AES-256-GCM (para reconstruir .pkpass quando necessário)
  applePassUpdatedAt: string;       // ISO (usado em passesUpdatedSince e Last-Modified)
  googleObjectId: string;           // "<issuerId>.card_<enterpriseId>_<phoneDigits>"
  googleWalletSyncedAt?: string;    // ISO
  createdAt: string;
  updatedAt: string;
};
```

### 4.2 `enterprises/{enterpriseId}/loyaltyLedger/{entryId}` (Extrato Imutável)
Chave determinística para operações vinculadas a pedido/venda: `{type}_{sourceId}` (ex.: `earn_online_ord123`, `redeem_pos_sale456`), garantindo **idempotência absoluta** em transações Firestore.

```ts
export type LoyaltyLedgerEntryDoc = {
  phoneDigits: string;
  type: 'earn_online' | 'earn_pos' | 'redeem_online' | 'redeem_pos' | 'adjustment' | 'reversal';
  sourceId: string;                 // orderId, saleId ou id manual
  stampsDelta: number;              // ex.: +1 ou -10 (quando converte em recompensa)
  pointsDelta: number;
  rewardsDelta: number;             // +1 ao fechar ciclo, -1 ao resgatar
  orderTotal: number;
  note?: string;
  actorUid?: string;
  createdAt: string;
};
```

### 4.3 `walletPassRegistrations/{registrationId}` (Raiz, Server-only)
Chave determinística `{deviceLibraryIdentifier}_{serialNumber}`:
```ts
export type WalletPassRegistrationDoc = {
  deviceLibraryIdentifier: string;
  passTypeIdentifier: string;
  serialNumber: string;
  pushToken: string;
  enterpriseId: string;
  phoneDigits: string;
  createdAt: string;
  updatedAt: string;
};
```

### 4.4 `enterprises/{enterpriseId}/walletCampaigns/{campaignId}`
```ts
export type WalletCampaignDoc = {
  title: string;
  message: string;                  // máx. 160 caracteres
  targetAudience: 'all_active' | 'near_reward' | 'has_reward';
  targetedCount: number;
  appleSentCount: number;
  googleSentCount: number;
  failedCount: number;
  createdByUid: string;
  createdAt: string;
};
```

### 4.5 `platformSecrets/wallet` (Server-only — `platformAdmin`)
```ts
export type PlatformWalletSecretsDoc = {
  qrHmacSecret: string;             // 32 bytes hex (assina QR Code + AES key para appleAuthToken)
  apple?: {
    enabled: boolean;
    passTypeIdentifier: string;     // ex.: "pass.br.com.seudominio.loyalty"
    teamIdentifier: string;         // 10 chars Apple Developer Team ID
    organizationName: string;       // fallback nome organização
    p12Base64: string;              // certificado Pass Type ID (.p12)
    p12Password: string;
    wwdrCertPem: string;            // Apple WWDR G4 PEM
  };
  google?: {
    enabled: boolean;
    issuerId: string;               // ID numérico do Google Wallet Console
    serviceAccountEmail: string;
    serviceAccountPrivateKeyPem: string;
  };
  updatedAt: string;
  updatedByUid: string;
};
```

### 4.6 Extensão de `onlineStore.loyalty` (Retrocompatível)
Mantém todos os campos já existentes (`enabled`, `stampsGoal`, `reaisPerPoint`, `minOrderValue`, `rewardType`, `rewardValue`, `rewardDescription`) e adiciona campos opcionais:
- `walletPassEnabled?: boolean` (default `true` quando `loyalty.enabled === true`)
- `walletCardColor?: string` (hex `#RRGGBB`, default `#00A76F`)
- `walletProximityMessage?: string` (máx. 120 chars; default `"Você está perto de <storeName>! Mostre seu cartão fidelidade."`)

### 4.7 Regras em `firestore.rules`
```text
match /platformSecrets/{docId} {
  allow read, write: if false;
}
match /walletPassRegistrations/{id} {
  allow read, write: if false;
}
match /enterprises/{enterpriseId}/loyaltyCards/{phoneDigits} {
  allow read: if erpHasPerm(enterpriseId, 'customers') || erpHasPerm(enterpriseId, 'pos');
  allow write: if false;
}
match /enterprises/{enterpriseId}/loyaltyLedger/{entryId} {
  allow read: if erpHasPerm(enterpriseId, 'customers') || erpHasPerm(enterpriseId, 'pos');
  allow write: if false;
}
match /enterprises/{enterpriseId}/walletCampaigns/{campaignId} {
  allow read: if erpHasPerm(enterpriseId, 'customers') || erpHasPerm(enterpriseId, 'pos');
  allow write: if false;
}
```
*Nota:* Clientes finais nunca leem `loyaltyCards` diretamente pelo Firestore SDK; acessam seu próprio cartão via `erpActions` exigindo Firebase Phone Auth (`request.auth.token.phone_number` correspondendo ao `phoneDigits`) ou sessão OTP verificada.

---

## 5. Regras de Domínio: Acúmulo, Resgate, QR Code e Backfill

### 5.1 Formato do QR Code Assinado
Payload compacto embutido no barcode da carteira (`PKBarcodeFormatQR` / `QR_CODE`):
```text
FID1:<enterpriseId>:<phoneDigits>:<cardCode>:<hmac16>
```
Onde `hmac16` são os primeiros 16 caracteres hex de `HMAC-SHA256(qrHmacSecret, "FID1:<enterpriseId>:<phoneDigits>:<cardCode>")`.
- O PDV envia a string lida para `erpActions → lookupLoyaltyCard({ enterpriseId, qrOrPhone })`.
- O servidor valida o HMAC com `crypto.timingSafeEqual` e confirma que `enterpriseId` no QR pertence à empresa do operador autenticado — impedindo falsificação de QR Code ou uso cruzado entre empresas.

### 5.2 Regras de Transação (`loyalty-ledger.js`)
1. **Ganho em Pedido Online / MCP (`earn_online`):**
   - Disparado em `acceptOnlineOrder` (quando o pedido é aceito pela loja e `loyalty.enabled === true` e `customerPhone` válido).
   - Se `order.total < loyalty.minOrderValue`: não pontua.
   - Transação atômica verifica se `loyaltyLedger/earn_online_<orderId>` já existe (idempotente).
   - Incrementa `stampsCount += 1`, `pointsBalance += Math.floor(order.total / reaisPerPoint)`, `totalOrdersCount += 1`, `totalEligibleSpent += order.total`.
   - Se `stampsCount >= stampsGoal`: `rewardsAvailable += 1`, `completedCycles += 1`, `stampsCount = stampsCount - stampsGoal`, gera mensagem de alerta *"Parabéns! Você completou {stampsGoal} selos em {storeName} e ganhou: {rewardSummary}!"*.
   - Caso contrário: gera mensagem *"Você ganhou +1 selo em {storeName}! Progresso: {stampsCount}/{stampsGoal}."*.
2. **Estorno (`reversal`):**
   - Se um pedido aceito for cancelado/rejeitado posteriormente e existir `earn_online_<orderId>`, grava `reversal_<orderId>` revertendo selos/pontos sem deixar saldo negativo.
3. **Resgate Online (`redeem_online`):**
   - Em `placeOnlineOrder`, se `request.data.redeemLoyaltyReward === true`: exige `request.auth.token.phone_number` (ou sessão MCP verificada) correspondente ao `customerPhone`, valida `rewardsAvailable >= 1` em transação, calcula o desconto (`discount_fixed`, `discount_percent` ou nota de `free_product`), aplica no `total` do pedido e debita `rewardsAvailable -= 1` com entrada `redeem_online_<orderId>`.
4. **PDV Balcão (`earn_pos` / `redeem_pos`):**
   - Chamado por `erpActions → recordPosLoyaltyTransaction({ enterpriseId, phoneDigits, saleId, saleTotal, redeemReward })` (exige permissão `pos`).
   - Aplica resgate (se `redeemReward === true` e `rewardsAvailable >= 1`) e crédito de selo/pontos (se `saleTotal >= minOrderValue`) em uma única transação Firestore idempotente por `saleId`.
5. **Backfill na 1ª Emissão:**
   - Quando um cliente antigo abre/emite seu cartão pela primeira vez e `loyaltyCards/{phoneDigits}` ainda não existe, o servidor contabiliza seus pedidos elegíveis existentes em `onlineOrders` (marcando `sourceId = orderId` no ledger) para não perder nenhum selo já exibido na vitrine atual.

---

## 6. Motores de Carteira Nativa (`Apple Wallet` & `Google Wallet`)

### 6.1 Apple Wallet (`.pkpass` + PassKit Web Service + APNs)
- **Construção do `.pkpass` (`apple-pass-builder.js`):**
  - Gera `pass.json` (`formatVersion: 1`, `passTypeIdentifier`, `teamIdentifier`, `serialNumber`, `organizationName`, `description`, `logoText: storeName`, `backgroundColor`, `foregroundColor`, `labelColor`, `webServiceURL`, `authenticationToken`).
  - Seção `storeCard`:
    - `headerFields`: `[{ key: "stamps", label: "SELOS", value: "7/10" }]`
    - `primaryFields`: `[{ key: "status", label: "FIDELIDADE", value: "1 Prêmio disponível!" | "350 pts" }]`
    - `secondaryFields`: `[{ key: "customer", label: "CLIENTE", value: customerName }, { key: "reward", label: "RECOMPENSA", value: rewardSummary }]`
    - `auxiliaryFields`: `[{ key: "alert", label: "NOVIDADE", value: lastAlertMessage, changeMessage: "%@" }]` *(este `changeMessage` é o gatilho oficial do iOS para exibir banner de notificação na tela de bloqueio)*.
    - `backFields`: regras do programa, WhatsApp da loja, código `FID-XXXX-YYYY` e link `<origin>/p/<slug>?utm_source=apple_wallet`.
  - `barcodes`: `[{ format: "PKBarcodeFormatQR", message: qrPayload, messageEncoding: "iso-8859-1", altText: cardCode }]`.
  - `locations`: se `deliveryArea.originLat` e `originLng` existirem, adiciona `[{ latitude, longitude, relevantText: walletProximityMessage }]`.
  - Imagens obrigatórias (`icon.png`, `icon@2x.png`, `logo.png`, `strip.png`): usa cache em memória / assets padrão da plataforma com fallback seguro caso o logo da loja não seja PNG válido (evitando rejeição silenciosa pelo iOS).
  - Calcula SHA-1 de cada arquivo em `manifest.json`, assina PKCS#7 detached (`signature`) com `node-forge` (`pkcs7.createSignedData()`, incluindo certificado do assinante + Apple WWDR G4) e empacota ZIP com `Content-Type: application/vnd.apple.pkpass`.
- **Download direto compatível com Safari iOS (`GET /wallet/passes/apple/:downloadToken.pkpass`):**
  - Em vez de devolver base64 para montar `Blob` no browser (bloqueado em várias versões do Safari iOS), `erpActions → issueCustomerWalletPass({ slug, platform: 'apple' })` emite um token HMAC-SHA256 stateless com validade de **2 minutos** (`{ enterpriseId, phoneDigits, exp }`) e retorna `downloadUrl: "<origin>/wallet/passes/apple/<token>.pkpass"`.
  - O frontend navega/abre essa URL direta, que responde `200` com `Content-Type: application/vnd.apple.pkpass` e `Content-Disposition: attachment; filename="fidelidade-<slug>.pkpass"`, disparando o modal nativo "Adicionar à Carteira" do iOS em 1 toque.
- **Apple PassKit Web Service (`passkit-webservice.js`):**
  1. `POST /wallet/apple/v1/devices/:deviceId/registrations/:passTypeId/:serial` — valida `Authorization: ApplePass <token>`, salva/atualiza `walletPassRegistrations`, retorna `201` (novo) ou `200` (já registrado).
  2. `DELETE /wallet/apple/v1/devices/:deviceId/registrations/:passTypeId/:serial` — valida token e remove registro (`200`).
  3. `GET /wallet/apple/v1/devices/:deviceId/registrations/:passTypeId` — suporta `?passesUpdatedSince=<tag>`, retorna `{ serialNumbers: [...], lastUpdated: "<epoch>" }` ou `204` se nada mudou.
  4. `GET /wallet/apple/v1/passes/:passTypeId/:serial` — valida token, respeita `If-Modified-Since` (`304 Not Modified`), gera `.pkpass` atualizado com `Last-Modified` e retorna `200`.
  5. `POST /wallet/apple/v1/log` — grava mensagens de diagnóstico estruturadas no Cloud Logging (`200`).
- **APNs Push (`apple-apns-client.js`):**
  - Abre conexão HTTP/2 TLS (`node:http2`) para `https://api.push.apple.com` usando certificado/chave do Pass Type ID extraídos do `.p12`.
  - Envia `POST /3/device/<pushToken>` com headers `apns-topic: <passTypeIdentifier>` e body `{}`.
  - Se APNs retornar `410 Unregistered` ou `400 BadDeviceToken`, remove o registro obsoleto de `walletPassRegistrations`.

### 6.2 Google Wallet (`LoyaltyClass` + `LoyaltyObject` + JWT RS256)
- **Sincronização de `LoyaltyClass` (`ensureStoreClass`):**
  - ID: `{issuerId}.store_{enterpriseId}`.
  - Chamada em `upsertOnlineStoreConfig` (não-bloqueante) e sob demanda na primeira emissão.
  - Define `issuerName: storeName`, `programName: "Fidelidade " + storeName`, `programLogo`, `heroImage`, `hexBackgroundColor: walletCardColor`, `reviewStatus: "UNDER_REVIEW"`, `locations` (quando `originLat/Lng` disponíveis) e `linksModuleData` apontando para `<origin>/p/<slug>?utm_source=google_wallet`.
- **Sincronização de `LoyaltyObject` (`issuePass` / `syncCardUpdate`):**
  - ID: `{issuerId}.card_{enterpriseId}_{phoneDigits}`.
  - Define `state: "ACTIVE"`, `accountId: cardCode`, `accountName: customerName`, `loyaltyPoints: { label: "Pontos", balance: { int: pointsBalance } }`, `secondaryLoyaltyPoints: { label: "Selos", balance: { string: "7/10" } }`, `barcode: { type: "QR_CODE", value: qrPayload, alternateText: cardCode }`, `textModulesData` (recompensa disponível + regras).
- **Link "Adicionar à Carteira do Google":**
  - Assina JWT RS256 com `serviceAccountPrivateKeyPem` contendo `iss`, `aud: "google"`, `typ: "savetowallet"`, `origins: [PUBLIC_STOREFRONT_BASE_URL]`, `payload: { loyaltyObjects: [{ id: googleObjectId }] }` e retorna `https://pay.google.com/gp/v/save/<jwt>`.
- **Notificação Push no Android:**
  - Após atualizar o `LoyaltyObject`, chama `POST https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/{objectId}/addMessage` com `{ message: { header: storeName, body: alertMessage, id: uniqueMsgId, messageType: "TEXT_AND_NOTIFY" } }`.

### 6.3 Campanhas Push & Anti-Spam (`wallet-campaigns.js`)
- Ação `erpActions → sendWalletCampaign({ enterpriseId, title, message, targetAudience })` (exige permissão `admin` ou `gestor`).
- Valida limite de **1 campanha manual a cada 24 horas por empresa** consultando o último documento em `walletCampaigns` (retorna `failed-precondition: campaign_rate_limited` com horário de liberação se excedido).
- Seleciona cartões conforme `targetAudience`:
  - `'all_active'`: todos com registro Apple ou Google sincronizado.
  - `'near_reward'`: clientes com `stampsGoal - stampsCount <= 2` e `rewardsAvailable === 0`.
  - `'has_reward'`: clientes com `rewardsAvailable >= 1`.
- Atualiza `lastAlertMessage` / `applePassUpdatedAt` nos cartões elegíveis e dispara em lotes de 20 (`Promise.allSettled`) para Apple APNs + Google `addMessage`.

---

## 7. Integração Frontend (Vitrine, PDV, Painel do Lojista e Platform Admin)

### 7.1 Vitrine Pública (`/p/:slug/*`)
- **Componente reutilizável `PublicWalletPassButtons`** (`src/sections/public-store/public-wallet-pass-buttons.tsx`):
  - Detecta plataforma (`iOS`, `Android`, `Desktop`) e chama `erpActions → issueCustomerWalletPass({ slug, platform })` usando a sessão autenticada do `getPublicCustomerAuth()`.
  - Exibe botão oficial **"Adicionar à Carteira da Apple"** (abre `downloadUrl` direto `/wallet/passes/apple/<token>.pkpass`, compatível com Safari iOS) e/ou **"Adicionar à Carteira do Google"** (abre link JWT `https://pay.google.com/gp/v/save/<jwt>`), além de modal com QR Code quando o cliente estiver no desktop.
  - Renderizado em:
    1. `PublicCustomerAccountDrawer` (dentro do card de Programa de Fidelidade, que passa a ler o saldo real de `getCustomerLoyaltyCard` em vez de estimar client-side).
    2. `PublicOrderStatusView` (banner pós-pedido: *"Salve seu Cartão Fidelidade no celular para ganhar alertas de selos e prêmios!"*).
- **Resgate no Checkout (`checkout-step-summary.tsx`):**
  - Quando o cliente autenticado possui `rewardsAvailable >= 1`, exibe toggle *"Resgatar recompensa fidelidade"* mostrando o desconto/brinde antes de finalizar.

### 7.2 PDV Balcão (`/dashboard/pos`)
- **Dialog `PosLoyaltyCardDialog`** (`src/sections/pos/pos-loyalty-card-dialog.tsx`):
  - Acionado por botão **"Fidelidade"** no `pos-checkout-view.tsx`.
  - Campo focado para leitor USB de QR Code / digitação do telefone + botão opcional de leitura por câmera (`BarcodeDetector` / fallback manual).
  - Mostra cartão do cliente (`cardCode`, selos `X/Y`, pontos, recompensas disponíveis) e checkbox **"Resgatar recompensa nesta venda"**.
  - Ao finalizar a venda no PDV, chama `recordPosLoyaltyTransaction` (não-bloqueante em caso de falha de rede offline, com aviso toast).

### 7.3 Painel do Lojista & Gestão (`/dashboard/loyalty`)
- **`account-online-store-form.tsx`**: adiciona no card de Fidelidade os campos `walletPassEnabled`, `walletCardColor`, `walletProximityMessage` e preview visual do cartão.
- **Nova tela `/dashboard/loyalty`** (seguindo estritamente o padrão oficial Minimals de `/dashboard/pos/sales`):
  - 4 indicadores `ErpTableAnalytic`: **Cartões Ativos**, **Com Carteira no Celular (Apple/Google)**, **Recompensas Disponíveis**, **Resgates Realizados**.
  - Tabs de status (`Todos`, `Com Recompensa`, `Perto do Prêmio`, `Na Carteira`) + `ErpTableToolbar` + tabela de clientes com saldo, selos e última movimentação.
  - Botão **"Enviar Alerta na Carteira"** abrindo dialog de campanha com contador de caracteres (160), seletor de público, preview da notificação e aviso da trava 1x/24h.
- Rota registrada em `src/routes/paths.ts`, `src/routes/sections/dashboard.tsx` (`PermissionGuard` `['customers', 'pos']`) e `src/layouts/config-nav-dashboard.tsx`.
- Traduções em `src/locales/langs/{pt,en,es}/common.json`.

### 7.4 Painel da Plataforma (`platformAdmin`)
- Novo card **`WalletCredentialsSettingsCard`** em `/dashboard/billing-settings` (restrito a `platformAdmin`):
  - Formulário para salvar credenciais Apple (`.p12`, senha, `passTypeIdentifier`, `teamIdentifier`, WWDR PEM) e Google (`issuerId`, Service Account JSON) via `erpActions → savePlatformWalletSecrets`.
  - Nunca retorna chaves privadas para o frontend (mostra apenas status `Configurado`, `teamIdentifier`/`issuerId` mascarados e data de atualização).
  - Botão **"Validar Credenciais"** (`erpActions → testPlatformWalletSecrets`).

---

## 8. Pré-requisitos Externos de Produção (Checklist Operacional)

Para ativar em produção (o desenvolvimento e testes automatizados funcionam com certificados sintéticos locais):
1. **Apple Wallet:** conta Apple Developer ativa → criar **Pass Type ID** (`pass.br.com.<dominio>.loyalty`) → gerar certificado `.p12` → baixar Apple WWDR G4 → salvar no card `WalletCredentialsSettingsCard` (`platformAdmin`).
2. **Google Wallet:** criar conta gratuita no **Google Pay & Wallet Console** → anotar `issuerId` → criar Service Account no Google Cloud com permissão no Console Google Wallet → gerar JSON key → salvar no card `WalletCredentialsSettingsCard`.
3. **AWS Amplify:** adicionar regra de Rewrite `200` para `/wallet/<*>` apontando para `walletGatewayHttp`.

---

## 9. Estratégia de Testes e Gates de Entrega

### 9.1 Testes Automatizados
- **Backend (`node --test` em `functions/wallet/`):**
  - `loyalty-ledger.test.cjs`: acúmulo, `minOrderValue`, virada de ciclo (`stampsGoal` → `rewardsAvailable`), resgate, estorno (`reversal`), backfill sem duplicação, idempotência por `sourceId` e validação HMAC-SHA256 do QR Code.
  - `apple-pass-builder.test.cjs`: geração do `pass.json` (`storeCard`, `changeMessage`, `locations` geofence, `barcodes`), validação de hashes SHA-1 no `manifest.json`, assinatura PKCS#7 válida usando certificado de teste gerado com `node-forge` e integridade do ZIP `.pkpass`.
  - `passkit-webservice.test.cjs`: validação do header `Authorization: ApplePass <token>`, fluxos `201`/`200`/`204`/`304`/`401` dos 5 endpoints oficiais Apple.
  - `google-wallet-provider.test.cjs`: montagem de `LoyaltyClass`/`LoyaltyObject`, validação do JWT RS256 (`savetowallet`) e bloqueio anti-spam de 1 campanha/24h.
- **Frontend (`vitest`):**
  - `src/sections/public-store/__tests__/wallet-platform.test.ts`: detecção iOS / Android / Samsung / Desktop e cálculo de desconto de recompensa no checkout.

### 9.2 Gates de Entrega
- `./node_modules/.bin/eslint --max-warnings=0 <arquivos_alterados>`
- `./node_modules/.bin/tsc --noEmit`
- `yarn vitest run`
- `node --test functions/wallet/*.test.cjs`
- `yarn check:amplify` (com build completo caso `package.json` ou `amplify.yml` sejam alterados)
- Deploy de `firestore.rules` somente via este repositório: `firebase deploy --only firestore:rules --project checkout-shop-b5bb3`.
