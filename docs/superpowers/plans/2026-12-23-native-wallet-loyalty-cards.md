# Cartão Fidelidade Nativo (Apple Wallet `.pkpass` & Google Wallet API) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Evoluir o programa de fidelidade (`onlineStore.loyalty`) para um **ledger omnichannel server-side** (Online/MCP + PDV balcão via QR Code assinado) com emissão e atualização em tempo real de cartões nativos na **Apple Wallet** (`.pkpass` assinado com `node-forge` + PassKit Web Service + APNs HTTP/2) e **Google Wallet** (`LoyaltyClass`/`LoyaltyObject` REST API + link RS256, cobrindo Android/Samsung), incluindo geofence por proximidade, alertas transacionais e campanhas push anti-spam.

**Architecture:** Um único container HTTP novo (**`walletGatewayHttp`**) atende os 5 endpoints oficiais do Apple PassKit Web Service (`/wallet/apple/v1/...`) e o download direto compatível com Safari iOS (`/wallet/passes/apple/:token.pkpass`), roteado via 1 regra Amplify Rewrite (`/wallet/<*>`). Todas as operações autenticadas do ERP, PDV, vitrine e `platformAdmin` rodam no router consolidado **`erpActions`** (`functions/index.js`). Credenciais centrais do SaaS ficam isoladas em `platformSecrets/wallet` (server-only), atendendo todos os lojistas sem mensalidade por cartão.

**Tech Stack:** Firebase Cloud Functions v2 (Node 22 CommonJS, `firebase-admin`, `node-forge`, `yazl`, `node:http2`, `node:crypto`), Firestore, Vite 5 + React 18 + TypeScript + MUI 5 + Zod + Vitest + Node `node --test`, AWS Amplify Hosting.

## Global Constraints

- Spec de referência: `docs/superpowers/specs/2026-12-23-native-wallet-loyalty-cards-design.md` (commit `eae5749`).
- Stack 100% Firebase + SPA Vite no AWS Amplify (Node `>=24.12.0` no front, Node `22` em `functions/`).
- Consolidar HTTP em **1 container (`walletGatewayHttp`)** (`maxInstances: 2, memory: '256MiB', concurrency: 80, timeoutSeconds: 60, cors: true`) e ações autenticadas no router **`erpActions`** (`functions/index.js`).
- `firestore.rules` canônico somente neste repositório: `platformSecrets/{docId}` e `walletPassRegistrations/{id}` com `allow read, write: if false;`; `loyaltyCards`, `loyaltyLedger` e `walletCampaigns` com `allow read: if erpHasPerm(enterpriseId, 'customers') || erpHasPerm(enterpriseId, 'pos'); allow write: if false;`.
- Idioma padrão da UI: Português Brasil (`pt`), com chaves obrigatórias em `src/locales/langs/{pt,en,es}/common.json`.
- Listagem `/dashboard/loyalty` segue estritamente o padrão Minimals oficial de `/dashboard/pos/sales` (`DashboardContent` + `CustomBreadcrumbs` + 1 `<Card>` com 4 `ErpTableAnalytic` + `<Tabs>` + `ErpTableToolbar` + `Table`).
- Vitrine pública usa `<Skeleton animation="wave" />` (nunca spinner full-page) e respeita `.cursor/rules/public-store-ux-perf.mdc`.
- Qualidade de código obrigatória em todo `.ts`/`.tsx`: `./node_modules/.bin/eslint --fix`, `./node_modules/.bin/eslint --max-warnings=0`, `./node_modules/.bin/tsc --noEmit`, `yarn vitest run` e `node --test` nas functions.
- Nenhum segredo/certificado hardcoded ou retornado ao client.

---

## File Map

| Arquivo | Ação | Responsabilidade |
|---------|------|------------------|
| `functions/wallet/loyalty-ledger.js` | Create | Cálculo puro de ciclos/pontos/descontos, QR HMAC-SHA256, transações idempotentes (`earn`, `redeem`, `reversal`, `backfill`) |
| `functions/wallet/loyalty-ledger.test.cjs` | Create | Testes unitários de ciclos, idempotência, estorno, backfill e validação HMAC |
| `firestore.rules` | Modify | Regras de `platformSecrets`, `walletPassRegistrations`, `loyaltyCards`, `loyaltyLedger`, `walletCampaigns` |
| `functions/online-orders.js` | Modify | Estender `sanitizeLoyaltyConfig` (`walletPassEnabled`, `walletCardColor`, `walletProximityMessage`), creditar/estornar fidelidade em `acceptOnlineOrder`/`rejectOnlineOrder` e resgatar recompensa em `placeOnlineOrder` |
| `functions/wallet/wallet-secrets.js` | Create | Leitura/validação de `platformSecrets/wallet`, cifragem AES-256-GCM para `appleAuthTokenEnc`, teste de `.p12` (`node-forge`) e OAuth2 Google |
| `functions/wallet/wallet-secrets.test.cjs` | Create | Testes unitários de criptografia, parsing `.p12` sintético e mascaramento seguro |
| `functions/package.json` | Modify | Adicionar `yazl` (empacotamento ZIP puro JS para `.pkpass`) |
| `functions/wallet/apple-pass-builder.js` | Create | Geração de `pass.json` (`storeCard`, `changeMessage`, `locations` geofence, QR), `manifest.json` SHA-1, PKCS#7 (`node-forge`) e `.pkpass` ZIP |
| `functions/wallet/apple-pass-builder.test.cjs` | Create | Testes unitários de `pass.json`, hashes SHA-1, assinatura PKCS#7 com cert sintético e integridade ZIP |
| `functions/wallet/apple-apns-client.js` | Create | Push HTTP/2 silencioso para APNs (`node:http2`) + limpeza de tokens `410 Unregistered` |
| `functions/wallet/apple-wallet-provider.js` | Create | Implementação `WalletProvider` para Apple Wallet + tokens HMAC de download direto (2 min) |
| `functions/wallet/passkit-webservice.js` | Create | Os 5 endpoints oficiais Apple PassKit Web Service + `GET /wallet/passes/apple/:token.pkpass` |
| `functions/wallet/passkit-webservice.test.cjs` | Create | Testes unitários dos 5 endpoints (`201`/`200`/`204`/`304`/`401`) e download direto |
| `functions/wallet/google-wallet-provider.js` | Create | `WalletProvider` Google Wallet (`LoyaltyClass`, `LoyaltyObject`, JWT RS256 `savetowallet`, `addMessage`) |
| `functions/wallet/google-wallet-provider.test.cjs` | Create | Testes unitários de payloads, RS256 JWT e `addMessage` |
| `functions/wallet/wallet-provider.js` | Create | Interface/orquestrador multi-provedor (`syncCustomerWalletPasses` não-bloqueante, pronto para Samsung Fase 2) |
| `functions/wallet/wallet-campaigns.js` | Create | Segmentação (`all_active`, `near_reward`, `has_reward`), trava anti-spam 1x/24h e disparo em lotes de 20 |
| `functions/wallet/wallet-campaigns.test.cjs` | Create | Testes unitários de segmentação, anti-spam 24h e batching |
| `functions/wallet/wallet-gateway.js` | Create | Entrypoint HTTP único `walletGatewayHttp` + handlers `erpActions` |
| `functions/index.js` | Modify | Exportar `walletGatewayHttp` e registrar `walletGateway.handlers` em `ERP_ACTION_HANDLERS` |
| `src/api/firestore/loyalty.ts` | Create | Tipos e chamadas Firestore/callables (`getCustomerLoyaltyCardCf`, `issueCustomerWalletPassCf`, `lookupLoyaltyCardCf`, `recordPosLoyaltyTransactionCf`, `sendWalletCampaignCf`, `listLoyaltyCards`, `savePlatformWalletSecretsCf`, `testPlatformWalletSecretsCf`) |
| `src/api/firestore/platform.ts` | Modify | Estender `OnlineStoreLoyaltyConfig` com `walletPassEnabled?`, `walletCardColor?`, `walletProximityMessage?` |
| `src/sections/public-store/wallet-platform.ts` | Create | Detecção iOS/Android/Samsung/Desktop + cálculo puro de desconto de recompensa |
| `src/sections/public-store/__tests__/wallet-platform.test.ts` | Create | Testes Vitest de detecção de plataforma e cálculo de desconto |
| `src/sections/public-store/public-wallet-pass-buttons.tsx` | Create | Botões nativos Apple Wallet / Google Wallet + modal QR no desktop |
| `src/sections/public-store/public-customer-account-drawer.tsx` | Modify | Ler saldo oficial do ledger + renderizar `PublicWalletPassButtons` |
| `src/sections/public-store/view/public-order-confirm-view.tsx` | Modify | Banner pós-pedido com `PublicWalletPassButtons` |
| `src/sections/public-store/checkout/checkout-step-summary.tsx` | Modify | Switch de resgate de recompensa fidelidade no checkout online |
| `src/sections/public-store/view/public-checkout-view.tsx` | Modify | Passar `redeemLoyaltyReward` para `placeOnlineOrderCf` e exibir desconto |
| `src/sections/pos/pos-loyalty-card-dialog.tsx` | Create | Dialog de leitura de QR/telefone do cartão fidelidade no PDV + opção de resgate |
| `src/sections/pos/view/pos-checkout-view.tsx` | Modify | Botão "Fidelidade" + aplicação de desconto de recompensa + chamada `recordPosLoyaltyTransactionCf` |
| `src/sections/loyalty/view/loyalty-list-view.tsx` | Create | Tela `/dashboard/loyalty` no padrão Minimals (4 KPIs `ErpTableAnalytic`, Tabs, `ErpTableToolbar`, tabela + modal campanha push) |
| `src/pages/dashboard/loyalty/index.tsx` | Create | Página lazy da rota `/dashboard/loyalty` |
| `src/routes/paths.ts`, `src/routes/sections/dashboard.tsx`, `src/layouts/config-nav-dashboard.tsx` | Modify | Registrar rota `/dashboard/loyalty` (`PermissionGuard` `['customers', 'pos']`) e item de menu |
| `src/sections/account/account-online-store-form.tsx` | Modify | Campos `walletPassEnabled`, `walletCardColor`, `walletProximityMessage` + preview do cartão |
| `src/sections/platform/billing-settings/wallet-credentials-settings-card.tsx` | Create | Card `platformAdmin` para configurar e validar credenciais Apple/Google Wallet |
| `src/sections/platform/billing-settings/view/billing-settings-view.tsx` | Modify | Renderizar `WalletCredentialsSettingsCard` |
| `src/locales/langs/{pt,en,es}/common.json` | Modify | Chaves i18n para fidelidade Wallet, PDV, `/dashboard/loyalty` e campanhas |

---

### Task 1: Loyalty Ledger Domain, Signed QR Code & `firestore.rules`

**Files:**
- Create: `functions/wallet/loyalty-ledger.js`
- Create: `functions/wallet/loyalty-ledger.test.cjs`
- Modify: `firestore.rules`

**Interfaces:**
- Consumes: `functions/mcp/mcp-auth-otp.js` (`normalizeBrPhoneDigits`)
- Produces:
  - `buildSignedQrPayload({ enterpriseId, phoneDigits, cardCode, hmacSecret }): string`
  - `verifySignedQrPayload(rawQr: string, hmacSecret: string): { ok: true, enterpriseId, phoneDigits, cardCode } | { ok: false, reason }`
  - `computeLoyaltyRewardDiscount(loyaltyConfig, subtotal: number): { discountAmount: number, label: string }`
  - `applyEarnCalculation({ card, loyaltyConfig, orderTotal }): { nextCard, stampsDelta, pointsDelta, rewardsDelta, alertMessage }`
  - `earnLoyaltyForOrder({ db, enterpriseId, phoneDigits, customerName, sourceType, sourceId, orderTotal, loyaltyConfig, storeName, hmacSecret, issuerId }): Promise<LedgerTxResult>`
  - `redeemLoyaltyReward({ db, enterpriseId, phoneDigits, sourceType, sourceId, loyaltyConfig, storeName, actorUid? }): Promise<LedgerTxResult>`
  - `reverseLoyaltyForOrder({ db, enterpriseId, phoneDigits, sourceId, storeName }): Promise<LedgerTxResult>`
  - `ensureOrBackfillLoyaltyCard({ db, enterpriseId, phoneDigits, customerName, loyaltyConfig, storeName, hmacSecret, issuerId }): Promise<LoyaltyCardDoc>`

- [ ] **Step 1: Write failing tests in `functions/wallet/loyalty-ledger.test.cjs`**

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildSignedQrPayload,
  verifySignedQrPayload,
  computeLoyaltyRewardDiscount,
  applyEarnCalculation,
} = require('./loyalty-ledger');

test('QR payload HMAC signs and verifies cleanly and rejects tampering', () => {
  const secret = '0123456789abcdef0123456789abcdef';
  const qr = buildSignedQrPayload({
    enterpriseId: 'ent-1',
    phoneDigits: '91988887777',
    cardCode: 'FID-8K4P-2910',
    hmacSecret: secret,
  });

  const ok = verifySignedQrPayload(qr, secret);
  assert.equal(ok.ok, true);
  assert.equal(ok.enterpriseId, 'ent-1');
  assert.equal(ok.phoneDigits, '91988887777');

  const tampered = qr.replace('ent-1', 'ent-2');
  assert.equal(verifySignedQrPayload(tampered, secret).ok, false);
});

test('applyEarnCalculation completes cycle at stampsGoal and grants reward', () => {
  const cfg = {
    enabled: true,
    stampsGoal: 5,
    reaisPerPoint: 10,
    minOrderValue: 20,
    rewardType: 'discount_fixed',
    rewardValue: 15,
    rewardDescription: 'R$ 15 off',
  };

  const underMin = applyEarnCalculation({
    card: { stampsCount: 4, pointsBalance: 40, completedCycles: 0, rewardsAvailable: 0, totalOrdersCount: 4, totalEligibleSpent: 100 },
    loyaltyConfig: cfg,
    orderTotal: 15,
    storeName: 'Super Açaí',
  });
  assert.equal(underMin.stampsDelta, 0);

  const cycleComplete = applyEarnCalculation({
    card: { stampsCount: 4, pointsBalance: 40, completedCycles: 0, rewardsAvailable: 0, totalOrdersCount: 4, totalEligibleSpent: 100 },
    loyaltyConfig: cfg,
    orderTotal: 35,
    storeName: 'Super Açaí',
  });
  assert.equal(cycleComplete.nextCard.stampsCount, 0);
  assert.equal(cycleComplete.nextCard.rewardsAvailable, 1);
  assert.equal(cycleComplete.nextCard.completedCycles, 1);
  assert.equal(cycleComplete.nextCard.pointsBalance, 43);
  assert.match(cycleComplete.alertMessage, /Parabéns/);
});

test('computeLoyaltyRewardDiscount handles fixed, percent and free_product', () => {
  assert.equal(computeLoyaltyRewardDiscount({ rewardType: 'discount_fixed', rewardValue: 20 }, 50).discountAmount, 20);
  assert.equal(computeLoyaltyRewardDiscount({ rewardType: 'discount_fixed', rewardValue: 60 }, 50).discountAmount, 50);
  assert.equal(computeLoyaltyRewardDiscount({ rewardType: 'discount_percent', rewardValue: 15 }, 80).discountAmount, 12);
  assert.equal(computeLoyaltyRewardDiscount({ rewardType: 'free_product', rewardValue: 0 }, 50).discountAmount, 0);
});
```

- [ ] **Step 2: Run test to verify RED**

Run: `node --test functions/wallet/loyalty-ledger.test.cjs`
Expected: FAIL (`Cannot find module './loyalty-ledger'`)

- [ ] **Step 3: Implement `functions/wallet/loyalty-ledger.js` and update `firestore.rules`**

Implementar:
- `buildSignedQrPayload` (`FID1:<enterpriseId>:<phoneDigits>:<cardCode>:<hmac16>`) e `verifySignedQrPayload` usando `crypto.timingSafeEqual`.
- `computeLoyaltyRewardDiscount`, `applyEarnCalculation`, `generateCardCode`.
- Transações Firestore idempotentes:
  - `earnLoyaltyForOrder` (chave `loyaltyLedger/${sourceType}_${sourceId}`)
  - `redeemLoyaltyReward` (chave `loyaltyLedger/${sourceType}_${sourceId}`, valida `rewardsAvailable >= 1`)
  - `reverseLoyaltyForOrder` (chave `loyaltyLedger/reversal_${sourceId}`, estorna sem deixar saldos negativos)
  - `ensureOrBackfillLoyaltyCard` (na 1ª criação, reconcilia pedidos elegíveis de `onlineOrders` sem duplicar nada).
- Em `firestore.rules`: adicionar bloqueios para `platformSecrets/{docId}`, `walletPassRegistrations/{id}`, e read-only (`erpHasPerm(enterpriseId, 'customers') || erpHasPerm(enterpriseId, 'pos')`, `allow write: if false`) para `loyaltyCards/{phoneDigits}`, `loyaltyLedger/{entryId}` e `walletCampaigns/{campaignId}`.

- [ ] **Step 4: Run tests (including in-memory Firestore transaction tests for idempotency/backfill/reversal) and commit**

Run: `node --test functions/wallet/loyalty-ledger.test.cjs`
Expected: PASS

```bash
git add functions/wallet/loyalty-ledger.js functions/wallet/loyalty-ledger.test.cjs firestore.rules
git commit -m "feat(wallet): add omnichannel loyalty ledger, HMAC-signed QR code and Firestore rules"
```

---

### Task 2: Online-Order Accrual, Reversal, Checkout Redemption & Loyalty Wallet Config

**Files:**
- Modify: `functions/online-orders.js`
- Modify: `functions/online-orders.test.cjs`

**Interfaces:**
- Consumes: `functions/wallet/loyalty-ledger.js`
- Produces:
  - `sanitizeLoyaltyConfig` aceitando `walletPassEnabled` (default `true`), `walletCardColor` (`#RRGGBB`, default `#00A76F`) e `walletProximityMessage` (máx. 120 chars).
  - `acceptOnlineOrder` chamando `earnLoyaltyForOrder` (não-bloqueante, com idempotência por `orderId`).
  - `rejectOnlineOrder` / cancelamento chamando `reverseLoyaltyForOrder` quando já creditado.
  - `placeOnlineOrder` suportando `redeemLoyaltyReward === true` (exige `request.auth?.token?.phone_number` ou sessão verificada correspondente ao telefone do pedido, valida `rewardsAvailable >= 1` via `redeemLoyaltyReward` e aplica `loyaltyDiscount` no `total`).

- [ ] **Step 1: Add failing tests in `functions/online-orders.test.cjs` for wallet loyalty config sanitization, accrual on accept and reward redemption**

- [ ] **Step 2: Run test to verify RED**

Run: `node --test functions/online-orders.test.cjs`
Expected: FAIL

- [ ] **Step 3: Implement wiring in `functions/online-orders.js`**

- Estender `sanitizeLoyaltyConfig` com `walletPassEnabled`, `walletCardColor` (regex `/^#[0-9a-fA-F]{6}$/`) e `walletProximityMessage`.
- Conectar ganho/estorno/resgate ao ledger de forma segura (ganho pós-aceite em `try/catch` não-bloqueante para nunca derrubar o aceite de pedido; resgate validado antes da gravação do pedido exigindo telefone autenticado).

- [ ] **Step 4: Run tests and commit**

Run: `node --test functions/online-orders.test.cjs functions/wallet/loyalty-ledger.test.cjs`
Expected: PASS

```bash
git add functions/online-orders.js functions/online-orders.test.cjs
git commit -m "feat(wallet): wire online order loyalty accrual, reversal, redemption and wallet config fields"
```

---

### Task 3: Platform Wallet Secrets Manager & Crypto Utilities

**Files:**
- Create: `functions/wallet/wallet-secrets.js`
- Create: `functions/wallet/wallet-secrets.test.cjs`

**Interfaces:**
- Consumes: `node-forge`, `node:crypto`, Firestore `platformSecrets/wallet`
- Produces:
  - `encryptSmallSecret(plaintext, keyHex): string` / `decryptSmallSecret(blob, keyHex): string` (AES-256-GCM)
  - `parseAppleP12Credentials(p12Base64, p12Password): { certPem, keyPem, subjectCn, validToIso }`
  - `loadPlatformWalletSecrets(db): Promise<PlatformWalletSecretsDoc>` (gera `qrHmacSecret` se ausente)
  - `maskWalletSecretsForClient(secrets): PublicWalletSecretsStatus` (nunca expõe `.p12`, senha ou private keys)
  - `handlers.savePlatformWalletSecrets(request)` (`platformAdmin` only)
  - `handlers.testPlatformWalletSecrets(request)` (`platformAdmin` only — valida `.p12` + WWDR e/ou Google Service Account PEM)

- [ ] **Step 1: Write failing tests in `functions/wallet/wallet-secrets.test.cjs`**

Gerar um certificado `.p12` sintético em memória usando `node-forge` no próprio teste para provar `parseAppleP12Credentials`, testar `encryptSmallSecret`/`decryptSmallSecret` (round-trip e falha em tamper de authTag) e provar que `maskWalletSecretsForClient` nunca retorna chaves privadas/senhas.

- [ ] **Step 2: Run test to verify RED**

Run: `node --test functions/wallet/wallet-secrets.test.cjs`
Expected: FAIL

- [ ] **Step 3: Implement `functions/wallet/wallet-secrets.js`**

- [ ] **Step 4: Run test to verify GREEN and commit**

Run: `node --test functions/wallet/wallet-secrets.test.cjs`
Expected: PASS

```bash
git add functions/wallet/wallet-secrets.js functions/wallet/wallet-secrets.test.cjs
git commit -m "feat(wallet): add platform wallet secrets encryption, .p12 validation and admin handlers"
```

---

### Task 4: Apple Wallet `.pkpass` Builder, APNs HTTP/2 Client & Provider

**Files:**
- Modify: `functions/package.json` (add `yazl`)
- Create: `functions/wallet/apple-pass-builder.js`
- Create: `functions/wallet/apple-pass-builder.test.cjs`
- Create: `functions/wallet/apple-apns-client.js`
- Create: `functions/wallet/apple-wallet-provider.js`

**Interfaces:**
- Consumes: `node-forge`, `yazl`, `node:http2`, `functions/wallet/wallet-secrets.js`, `functions/wallet/loyalty-ledger.js`
- Produces:
  - `buildApplePassJson({ card, store, enterprise, loyaltyConfig, appleConfig, baseUrl, authToken, qrPayload }): object`
  - `signManifestPkcs7(manifestBuffer, { certPem, keyPem, wwdrCertPem }): Buffer`
  - `buildSignedPkpassBuffer(params): Promise<Buffer>`
  - `sendApnsPassUpdate({ pushToken, passTypeIdentifier, certPem, keyPem }): Promise<{ ok: boolean, status: number, unregistered?: boolean }>`
  - `createAppleDownloadToken({ enterpriseId, phoneDigits, hmacSecret, ttlMs }): string`
  - `verifyAppleDownloadToken(token, hmacSecret): { ok: true, enterpriseId, phoneDigits } | { ok: false }`

- [ ] **Step 1: Install `yazl` in `functions/`**

Run: `cd functions && yarn add yazl && cd ..`

- [ ] **Step 2: Write failing tests in `functions/wallet/apple-pass-builder.test.cjs`**

Testar:
- `buildApplePassJson`: `storeCard`, `headerFields` (`7/10`), `primaryFields` (recompensa vs pontos), `auxiliaryFields` com `changeMessage: "%@"`, `barcodes` `PKBarcodeFormatQR`, `locations` geofence quando `originLat/Lng` presente e omitido quando ausente, `webServiceURL`.
- `buildSignedPkpassBuffer` com certificado `.p12` + WWDR sintéticos gerados via `node-forge`: valida assinatura mágica ZIP (`PK\x03\x04`), presença de `pass.json`, `manifest.json` (com SHA-1 exato de cada arquivo), `signature` (DER PKCS#7 parseável via `forge.pkcs7.messageFromAsn1`) e `icon.png`.
- `createAppleDownloadToken` / `verifyAppleDownloadToken` (TTL 2 min, rejeita expirado e adulterado).

- [ ] **Step 3: Run test to verify RED**

Run: `node --test functions/wallet/apple-pass-builder.test.cjs`
Expected: FAIL

- [ ] **Step 4: Implement `apple-pass-builder.js`, `apple-apns-client.js` and `apple-wallet-provider.js`**

- Incluir PNGs mínimos válidos (1×1 / ícone base em base64 embutido como fallback garantido caso o logo da loja seja WebP/SVG ou inacessível, impedindo rejeição pelo iOS).
- `apple-apns-client.js` usando `node:http2` conectando em `https://api.push.apple.com` com `{ cert, key }`, retornando `{ ok: false, status: 410, unregistered: true }` quando o device desinstalou o cartão (para limpar `walletPassRegistrations`).

- [ ] **Step 5: Run tests and commit**

Run: `node --test functions/wallet/apple-pass-builder.test.cjs`
Expected: PASS

```bash
git add functions/package.json functions/yarn.lock functions/wallet/apple-pass-builder.js functions/wallet/apple-pass-builder.test.cjs functions/wallet/apple-apns-client.js functions/wallet/apple-wallet-provider.js
git commit -m "feat(wallet): add Apple Wallet .pkpass PKCS#7 builder, APNs HTTP/2 client and download tokens"
```

---

### Task 5: Apple PassKit Web Service (5 Official Endpoints) & Direct Safari `.pkpass` Download

**Files:**
- Create: `functions/wallet/passkit-webservice.js`
- Create: `functions/wallet/passkit-webservice.test.cjs`

**Interfaces:**
- Consumes: `functions/wallet/apple-wallet-provider.js`, `functions/wallet/wallet-secrets.js`, Firestore (`walletPassRegistrations`, `loyaltyCards`)
- Produces:
  - `handleAppleWalletRoute(req, res, subPath, deps): Promise<boolean>` cobrindo:
    1. `GET /wallet/passes/apple/:downloadToken.pkpass` (`Content-Type: application/vnd.apple.pkpass`, `Content-Disposition: attachment; filename="fidelidade-<slug>.pkpass"`, `Cache-Control: no-store`)
    2. `POST /wallet/apple/v1/devices/:deviceId/registrations/:passTypeId/:serial` (`201`/`200`/`401`)
    3. `DELETE /wallet/apple/v1/devices/:deviceId/registrations/:passTypeId/:serial` (`200`/`401`)
    4. `GET /wallet/apple/v1/devices/:deviceId/registrations/:passTypeId` (`?passesUpdatedSince=`, `200`/`204`)
    5. `GET /wallet/apple/v1/passes/:passTypeId/:serial` (`If-Modified-Since` → `304`, `Last-Modified`, `.pkpass` `200`/`401`)
    6. `POST /wallet/apple/v1/log` (`200`)

- [ ] **Step 1: Write failing tests in `functions/wallet/passkit-webservice.test.cjs`**

Cobrir todos os 6 endpoints (incluindo rejeição `401` sem/com `Authorization: ApplePass <bad>`, `201` no 1º registro e `200` no re-registro, `204` quando `passesUpdatedSince` é mais recente, `304` em `If-Modified-Since`, e `Content-Type: application/vnd.apple.pkpass` no download direto Safari iOS).

- [ ] **Step 2: Run test to verify RED**

Run: `node --test functions/wallet/passkit-webservice.test.cjs`
Expected: FAIL

- [ ] **Step 3: Implement `functions/wallet/passkit-webservice.js`**

- [ ] **Step 4: Run test to verify GREEN and commit**

Run: `node --test functions/wallet/passkit-webservice.test.cjs`
Expected: PASS

```bash
git add functions/wallet/passkit-webservice.js functions/wallet/passkit-webservice.test.cjs
git commit -m "feat(wallet): implement Apple PassKit Web Service (5 endpoints) and direct Safari .pkpass download"
```

---

### Task 6: Google Wallet Provider, Campaigns Push Engine & Consolidated `walletGatewayHttp`

**Files:**
- Create: `functions/wallet/google-wallet-provider.js`
- Create: `functions/wallet/google-wallet-provider.test.cjs`
- Create: `functions/wallet/wallet-provider.js`
- Create: `functions/wallet/wallet-campaigns.js`
- Create: `functions/wallet/wallet-campaigns.test.cjs`
- Create: `functions/wallet/wallet-gateway.js`
- Modify: `functions/index.js`

**Interfaces:**
- Consumes: `functions/wallet/loyalty-ledger.js`, `functions/wallet/wallet-secrets.js`, `functions/wallet/apple-wallet-provider.js`, `functions/wallet/passkit-webservice.js`
- Produces:
  - `buildGoogleLoyaltyClassPayload`, `buildGoogleLoyaltyObjectPayload`, `signGoogleSaveJwt` (`https://pay.google.com/gp/v/save/<jwt>`)
  - `syncCustomerWalletPasses({ db, enterpriseId, phoneDigits, alertMessage })` (não-bloqueante)
  - `sendWalletCampaign({ db, enterpriseId, title, message, targetAudience, actorUid })` (trava 1x/24h + batch 20)
  - `exports.walletGatewayHttp` em `functions/index.js`
  - Handlers registrados em `ERP_ACTION_HANDLERS`: `getCustomerLoyaltyCard`, `issueCustomerWalletPass`, `lookupLoyaltyCard`, `recordPosLoyaltyTransaction`, `sendWalletCampaign`, `savePlatformWalletSecrets`, `testPlatformWalletSecrets`

- [ ] **Step 1: Write failing tests in `google-wallet-provider.test.cjs` and `wallet-campaigns.test.cjs`**

Testar:
- `LoyaltyClass` (logo, cor hex, `locations` geofence, `linksModuleData` com `utm_source=google_wallet`) e `LoyaltyObject` (`loyaltyPoints`, `secondaryLoyaltyPoints`, QR barcode).
- Assinatura JWT RS256 verificável com a chave pública correspondente gerada via `node:crypto` (`generateKeyPairSync('rsa', ...)`).
- Segmentação de campanhas (`all_active`, `near_reward`, `has_reward`), bloqueio `campaign_rate_limited` dentro de 24h e disparo em lotes de 20 com `Promise.allSettled`.

- [ ] **Step 2: Run tests to verify RED**

Run: `node --test functions/wallet/google-wallet-provider.test.cjs functions/wallet/wallet-campaigns.test.cjs`
Expected: FAIL

- [ ] **Step 3: Implement `google-wallet-provider.js`, `wallet-provider.js`, `wallet-campaigns.js`, `wallet-gateway.js` and wire `functions/index.js`**

- Conectar `syncCustomerWalletPasses` (não-bloqueante) ao final de `earnLoyaltyForOrder` / `redeemLoyaltyReward` / `recordPosLoyaltyTransaction`.
- Validar Firebase Phone Auth (`request.auth?.token?.phone_number`) em `getCustomerLoyaltyCard` e `issueCustomerWalletPass` (nunca permite emitir cartão de outro telefone!).

- [ ] **Step 4: Run ALL backend tests and commit**

Run: `node -c functions/index.js && node --test functions/wallet/*.test.cjs functions/online-orders.test.cjs`
Expected: PASS

```bash
git add functions/wallet/google-wallet-provider.js functions/wallet/google-wallet-provider.test.cjs functions/wallet/wallet-provider.js functions/wallet/wallet-campaigns.js functions/wallet/wallet-campaigns.test.cjs functions/wallet/wallet-gateway.js functions/index.js
git commit -m "feat(wallet): add Google Wallet provider, push campaigns engine and consolidated walletGatewayHttp"
```

---

### Task 7: Public Storefront Wallet UX & Online Checkout Reward Redemption

**Files:**
- Create: `src/api/firestore/loyalty.ts`
- Modify: `src/api/firestore/platform.ts`
- Create: `src/sections/public-store/wallet-platform.ts`
- Create: `src/sections/public-store/__tests__/wallet-platform.test.ts`
- Create: `src/sections/public-store/public-wallet-pass-buttons.tsx`
- Modify: `src/sections/public-store/public-customer-account-drawer.tsx`
- Modify: `src/sections/public-store/view/public-order-confirm-view.tsx`
- Modify: `src/sections/public-store/checkout/checkout-step-summary.tsx`
- Modify: `src/sections/public-store/view/public-checkout-view.tsx`

**Interfaces:**
- Consumes: `erpActions` (`getCustomerLoyaltyCard`, `issueCustomerWalletPass`), `getPublicCustomerAuth`
- Produces:
  - `detectWalletPlatform(userAgent: string): 'ios' | 'android' | 'desktop'`
  - `calculateClientRewardDiscount(loyalty, subtotal): number`
  - `<PublicWalletPassButtons slug={slug} storeName={storeName} />` (com `<Skeleton animation="wave" />` durante carregamento e modal QR no desktop)
  - Toggle *"Resgatar recompensa fidelidade"* no resumo do checkout online quando `rewardsAvailable >= 1`.

- [ ] **Step 1: Write failing Vitest tests in `src/sections/public-store/__tests__/wallet-platform.test.ts`**

Testar detecção iOS (iPhone/iPad Safari), Android (Chrome/Samsung Internet), Desktop, e cálculo de desconto (`discount_fixed`, `discount_percent`, `free_product`, cap no subtotal).

- [ ] **Step 2: Run Vitest to verify RED**

Run: `yarn vitest run src/sections/public-store/__tests__/wallet-platform.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `src/api/firestore/loyalty.ts`, `wallet-platform.ts`, `PublicWalletPassButtons` and wire into Drawer, Order Confirm & Checkout**

- Garantir que `PublicCustomerAccountDrawer` consome o saldo oficial de `getCustomerLoyaltyCardCf` (com fallback seguro se ainda não carregado) e exibe `PublicWalletPassButtons`.
- Garantir `<Skeleton animation="wave" />` e respeito a `.cursor/rules/public-store-ux-perf.mdc` (ambos modos online e mesa).

- [ ] **Step 4: Run ESLint, TSC & Vitest, then commit**

Run:
```bash
./node_modules/.bin/eslint --fix src/api/firestore/loyalty.ts src/api/firestore/platform.ts src/sections/public-store/wallet-platform.ts src/sections/public-store/__tests__/wallet-platform.test.ts src/sections/public-store/public-wallet-pass-buttons.tsx src/sections/public-store/public-customer-account-drawer.tsx src/sections/public-store/view/public-order-confirm-view.tsx src/sections/public-store/checkout/checkout-step-summary.tsx src/sections/public-store/view/public-checkout-view.tsx
./node_modules/.bin/eslint --max-warnings=0 src/api/firestore/loyalty.ts src/api/firestore/platform.ts src/sections/public-store/wallet-platform.ts src/sections/public-store/__tests__/wallet-platform.test.ts src/sections/public-store/public-wallet-pass-buttons.tsx src/sections/public-store/public-customer-account-drawer.tsx src/sections/public-store/view/public-order-confirm-view.tsx src/sections/public-store/checkout/checkout-step-summary.tsx src/sections/public-store/view/public-checkout-view.tsx
./node_modules/.bin/tsc --noEmit
yarn vitest run src/sections/public-store/__tests__
```
Expected: 0 errors, 0 warnings, all tests PASS.

```bash
git add src/api/firestore/loyalty.ts src/api/firestore/platform.ts src/sections/public-store/wallet-platform.ts src/sections/public-store/__tests__/wallet-platform.test.ts src/sections/public-store/public-wallet-pass-buttons.tsx src/sections/public-store/public-customer-account-drawer.tsx src/sections/public-store/view/public-order-confirm-view.tsx src/sections/public-store/checkout/checkout-step-summary.tsx src/sections/public-store/view/public-checkout-view.tsx
git commit -m "feat(public-store): add Apple/Google Wallet pass buttons and loyalty reward redemption at checkout"
```

---

### Task 8: POS Omnichannel Loyalty QR Scanner & Redemption

**Files:**
- Create: `src/sections/pos/pos-loyalty-card-dialog.tsx`
- Modify: `src/sections/pos/view/pos-checkout-view.tsx`

**Interfaces:**
- Consumes: `lookupLoyaltyCardCf`, `recordPosLoyaltyTransactionCf` (`src/api/firestore/loyalty.ts`)
- Produces:
  - `<PosLoyaltyCardDialog open onClose enterpriseId loyaltyConfig onApplyCard={({ card, redeemReward, discountAmount }) => ...} />`
  - Botão **"Fidelidade"** no PDV balcão vinculando cartão lido (QR USB / câmera / telefone), aplicando desconto de resgate se marcado e registrando transação de fidelidade pós-venda (`try/catch` não-bloqueante para manter PDV offline-first resiliente).

- [ ] **Step 1: Implement `src/sections/pos/pos-loyalty-card-dialog.tsx`**

- Input focado para leitor QR/barcode USB ou telefone, suporte opcional a câmera (`BarcodeDetector` quando disponível no browser), exibição clara do cartão (`cardCode`, selos `X/Y`, pontos, recompensas disponíveis) e checkbox *"Resgatar recompensa nesta venda"*.

- [ ] **Step 2: Wire into `src/sections/pos/view/pos-checkout-view.tsx`**

- Exibir chip do cartão vinculado + desconto aplicado (quando resgate ativo).
- Após `createSale` concluir com sucesso, chamar `recordPosLoyaltyTransactionCf` em `try/catch` (em modo offline mostra toast informando que a venda foi salva e a pontuação pode ser sincronizada depois).

- [ ] **Step 3: Run ESLint, TSC & Vitest, then commit**

Run:
```bash
./node_modules/.bin/eslint --fix src/sections/pos/pos-loyalty-card-dialog.tsx src/sections/pos/view/pos-checkout-view.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/pos-loyalty-card-dialog.tsx src/sections/pos/view/pos-checkout-view.tsx
./node_modules/.bin/tsc --noEmit
yarn vitest run
```
Expected: 0 errors, 0 warnings, all tests PASS.

```bash
git add src/sections/pos/pos-loyalty-card-dialog.tsx src/sections/pos/view/pos-checkout-view.tsx
git commit -m "feat(pos): add loyalty QR card scanner, reward redemption and automatic points accrual at POS"
```

---

### Task 9: `/dashboard/loyalty` Management Screen, Store Wallet Visuals, Platform Admin Credentials, i18n & Full Gate

**Files:**
- Create: `src/sections/loyalty/view/loyalty-list-view.tsx`
- Create: `src/pages/dashboard/loyalty/index.tsx`
- Modify: `src/routes/paths.ts`
- Modify: `src/routes/sections/dashboard.tsx`
- Modify: `src/layouts/config-nav-dashboard.tsx`
- Modify: `src/sections/account/account-online-store-form.tsx`
- Create: `src/sections/platform/billing-settings/wallet-credentials-settings-card.tsx`
- Modify: `src/sections/platform/billing-settings/view/billing-settings-view.tsx`
- Modify: `src/locales/langs/{pt,en,es}/common.json`

**Interfaces:**
- Consumes: `listLoyaltyCards`, `sendWalletCampaignCf`, `savePlatformWalletSecretsCf`, `testPlatformWalletSecretsCf`
- Produces:
  - Rota `/dashboard/loyalty` (`PermissionGuard` `['customers', 'pos']`) no padrão Minimals oficial (4 `ErpTableAnalytic` + `<Tabs>` + `ErpTableToolbar` + `Table` + modal de campanha push com trava 1x/24h e contador 160 chars).
  - Campos `walletPassEnabled`, `walletCardColor`, `walletProximityMessage` + preview visual do cartão em `account-online-store-form.tsx`.
  - Card `WalletCredentialsSettingsCard` (`platformAdmin`) em `/dashboard/billing-settings`.

- [ ] **Step 1: Add complete i18n keys in `pt`, `en`, and `es` `common.json`**

- [ ] **Step 2: Create `/dashboard/loyalty` (`loyalty-list-view.tsx`, page, routes & sidebar nav)**

- Seguir rigorosamente `AGENTS.md §3` (4 indicadores `ErpTableAnalytic` em `<Scrollbar>` + `<Divider />` + `<Tabs>` + `ErpTableToolbar` + `Table` + `<ConfirmDialog>` para disparo de campanha push).

- [ ] **Step 3: Add Wallet visual fields in `account-online-store-form.tsx` and `WalletCredentialsSettingsCard` in `billing-settings-view.tsx`**

- [ ] **Step 4: Run complete verification gate across the entire repo**

Run:
```bash
./node_modules/.bin/eslint --fix src/sections/loyalty/view/loyalty-list-view.tsx src/pages/dashboard/loyalty/index.tsx src/routes/paths.ts src/routes/sections/dashboard.tsx src/layouts/config-nav-dashboard.tsx src/sections/account/account-online-store-form.tsx src/sections/platform/billing-settings/wallet-credentials-settings-card.tsx src/sections/platform/billing-settings/view/billing-settings-view.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/loyalty/view/loyalty-list-view.tsx src/pages/dashboard/loyalty/index.tsx src/routes/paths.ts src/routes/sections/dashboard.tsx src/layouts/config-nav-dashboard.tsx src/sections/account/account-online-store-form.tsx src/sections/platform/billing-settings/wallet-credentials-settings-card.tsx src/sections/platform/billing-settings/view/billing-settings-view.tsx
./node_modules/.bin/tsc --noEmit
yarn vitest run
node --test functions/wallet/*.test.cjs functions/online-orders.test.cjs functions/ai-discovery/*.test.cjs functions/mcp/*.test.cjs
yarn check:amplify
```
Expected: 0 errors, 0 warnings, all Vitest + Node tests PASS, full Amplify build green.

- [ ] **Step 5: Commit**

```bash
git add src/sections/loyalty/view/loyalty-list-view.tsx src/pages/dashboard/loyalty/index.tsx src/routes/paths.ts src/routes/sections/dashboard.tsx src/layouts/config-nav-dashboard.tsx src/sections/account/account-online-store-form.tsx src/sections/platform/billing-settings/wallet-credentials-settings-card.tsx src/sections/platform/billing-settings/view/billing-settings-view.tsx src/locales/langs/pt/common.json src/locales/langs/en/common.json src/locales/langs/es/common.json
git commit -m "feat(wallet): add /dashboard/loyalty management, store wallet visuals, platform credentials card and i18n"
```
