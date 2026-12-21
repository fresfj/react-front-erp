# WhatsApp Auto-resposta Rápida & Atendente IA no n8n + Redis (Custo Zero Firebase) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mover 100% do recebimento de mensagens WhatsApp (`MESSAGES_UPSERT`), auto-resposta rápida com link `/p/:slug` e Atendente IA (Google Gemini) para o n8n da DS3I + Redis (`db1`), mantendo Push Sync leve a partir do ERP e validando todo o fluxo ponta a ponta na conta `DS3I Desenvolvimento`.

**Architecture:** O ERP sincroniza um snapshot JSON leve do tenant (`autoReply`, `aiAssistant`, horários, taxas e top 40 produtos online) para o webhook `POST /webhook/erp-whatsapp-sync` do n8n apenas quando o administrador salva configurações ou ativa o webhook em `/dashboard/account/whatsapp`. O n8n armazena esse snapshot no Redis (`db1`) e atende `MESSAGES_UPSERT` da Evolution API via `POST /webhook/erp-whatsapp-inbound` usando exclusivamente Redis (dedupe, cooldown, handoff, histórico de 6 turnos) + Google Gemini + Evolution API, resultando em zero invocações de Cloud Function e zero leituras/escritas no Firestore por mensagem recebida.

**Tech Stack:** Firebase Cloud Functions v2 (Node 22, CommonJS), React 18 + TypeScript + MUI 5 (Vite), n8n Workflow SDK (via `user-n8n-mcp`), Redis (`db1`), Evolution API v2 (`https://evo.ds3i.com.br`), Google Gemini (`gemini-2.5-flash`).

## Global Constraints

- Custo zero no Firebase para mensagens recebidas (`MESSAGES_UPSERT` aponta exclusivamente para `https://webhook.ds3i.com.br/webhook/erp-whatsapp-inbound`).
- `x-erp-sync-secret` salvo exclusivamente em `platformSecrets/aiAssistant` (nunca exposto no bundle Vite nem retornado ao client).
- Reutilizar credenciais já existentes no n8n: Redis `SJo95oT81iWAd9MZ` (`Redis account (n8n - db1)`), Evolution API `oYAvmRCrIFJescew` (`Evolution API`), Gemini `VEdFGKjVbptfrr6W` (`Google Gemini(PaLM) Api account`).
- Regra de ouro de qualidade no frontend: `./node_modules/.bin/eslint --fix`, `./node_modules/.bin/eslint --max-warnings=0`, `./node_modules/.bin/tsc --noEmit` e `yarn check:amplify --skip-build`.
- Todo workflow n8n segue o protocolo oficial do MCP: `get_user_preferences` → `get_workflow_sdk_reference` → `get_workflow_best_practices` → `search_nodes` → `get_node_types` → `validate_workflow` → `create_workflow_from_code` → `publish_workflow`.

---

## File Structure

| Arquivo / Artefato | Responsabilidade |
|---|---|
| `functions/whatsapp/n8n-sync.js` (novo) | Montagem pura do payload de snapshot (`buildN8nTenantSnapshot`) e envio HTTP com timeout 8s e tratamento não-bloqueante (`pushTenantSnapshotToN8n`). |
| `functions/whatsapp/n8n-sync.test.cjs` (novo) | Testes unitários (`node:test`) cobrindo montagem do snapshot, headers de autenticação, sucesso, HTTP 401/500 e timeout. |
| `functions/whatsapp/whatsapp-service.js` (modificar) | Persistir `n8nSyncWebhookUrl` e `n8nSyncSecret` em `platformSecrets/aiAssistant`, expor `n8nSyncSecretConfigured` no status e chamar `syncEnterpriseWhatsappToN8n` em `saveEnterpriseWhatsappSettings` e `enableWhatsappAttendanceWebhook`. |
| `src/api/firestore/whatsapp.ts` (modificar) | Estender `AiPlatformStatus`, `updateAiPlatformConfigCf`, `saveEnterpriseWhatsappSettingsCf` e `enableWhatsappAttendanceWebhookCf`. |
| `src/sections/platform/billing-settings/ai-assistant-settings-card.tsx` (modificar) | Campos `URL de Sync n8n (Redis)` e `Segredo de Sync n8n (x-erp-sync-secret)` no card global de IA da Plataforma. |
| `src/sections/account/account-whatsapp-view.tsx` (modificar) | Exibir feedback visual (`toast.success` / `toast.warning`) sobre a sincronização com o n8n/Redis ao salvar configurações ou ativar o webhook. |
| n8n Workflow 1: `ERP WhatsApp — Sync Tenant Redis` | Recebe `POST /webhook/erp-whatsapp-sync`, valida `x-erp-sync-secret` e grava `erp:wa:tenant:{instanceName}` no Redis `db1`. |
| n8n Workflow 2: `ERP WhatsApp — Inbound AutoReply & IA Gemini` | Recebe `POST /webhook/erp-whatsapp-inbound`, filtra anti-loop, deduplica/controla cooldown/handoff/memória no Redis `db1`, executa Auto-resposta rápida (< 1s) ou Atendente IA (Gemini com fallback determinístico) e responde via Evolution API. |

---

### Task 1: Módulo de Push Sync n8n com TDD (`functions/whatsapp/n8n-sync.js`)

**Files:**
- Create: `functions/whatsapp/n8n-sync.js`
- Create: `functions/whatsapp/n8n-sync.test.cjs`

**Interfaces:**
- Consumes: `normalizeAutoReplyConfig`, `normalizeAiAssistantConfig` de `functions/whatsapp/ai-assistant.js`; `normalizeBrWhatsappNumber` de `functions/whatsapp/evolution-client.js`.
- Produces:
  - `buildN8nTenantSnapshot({ enterpriseId, enterprise, storeContext, nowIso })` → objeto JSON conforme contrato da seção 2.3 da spec.
  - `pushTenantSnapshotToN8n({ syncUrl, syncSecret, snapshot, fetchImpl, timeoutMs })` → `Promise<{ synced: boolean; warning: string | null }>`.

- [ ] **Step 1: Write the failing test**

Create `functions/whatsapp/n8n-sync.test.cjs`:

```javascript
const test = require('node:test');
const assert = require('node:assert/strict');

const { buildN8nTenantSnapshot, pushTenantSnapshotToN8n } = require('./n8n-sync');

test('buildN8nTenantSnapshot builds clean multi-tenant payload for Redis', () => {
  const snapshot = buildN8nTenantSnapshot({
    enterpriseId: 'ent-ds3i',
    enterprise: {
      tradeName: 'DS3I Desenvolvimento',
      onlineStore: {
        slug: 'ds3i',
        openingHours: [{ day: 1, open: '08:00', close: '18:00', closed: false }],
      },
      whatsappIntegration: {
        enabled: true,
        instanceName: 'ULTRA_DS3I',
        ownerAlertPhone: '(91) 98888-7777',
        autoReply: { enabled: true, cooldownHours: 6, onlyWhenStoreClosed: false },
        aiAssistant: { enabled: true, assistantName: 'Assistente DS3I', tone: 'friendly' },
      },
    },
    storeContext: {
      storeName: 'DS3I Desenvolvimento',
      slug: 'ds3i',
      catalogUrl: 'https://app.ds3i.com.br/p/ds3i',
      estimatedMinutes: 30,
      acceptDelivery: true,
      acceptPickup: true,
      defaultDeliveryFee: 5,
      paymentMethods: ['pix', 'cash'],
      products: [
        { name: 'Açaí 500ml', category: 'Açaís', price: 22.5, description: 'Puro' },
      ],
    },
    nowIso: '2026-12-21T21:30:00.000Z',
  });

  assert.equal(snapshot.enterpriseId, 'ent-ds3i');
  assert.equal(snapshot.instanceName, 'ULTRA_DS3I');
  assert.equal(snapshot.enabled, true);
  assert.equal(snapshot.catalogUrl, 'https://app.ds3i.com.br/p/ds3i');
  assert.equal(snapshot.ownerAlertPhone, '5591988887777');
  assert.equal(snapshot.autoReply.enabled, true);
  assert.equal(snapshot.aiAssistant.assistantName, 'Assistente DS3I');
  assert.equal(snapshot.products.length, 1);
  assert.equal(snapshot.openingHours.length, 1);
  assert.equal(snapshot.syncedAt, '2026-12-21T21:30:00.000Z');
});

test('pushTenantSnapshotToN8n skips gracefully when syncUrl is empty', async () => {
  const res = await pushTenantSnapshotToN8n({
    syncUrl: '',
    syncSecret: 'sec',
    snapshot: { instanceName: 'ULTRA_DS3I' },
  });
  assert.deepEqual(res, { synced: false, warning: null });
});

test('pushTenantSnapshotToN8n sends x-erp-sync-secret header and returns synced true on 200', async () => {
  let captured = null;
  const fakeFetch = async (url, init) => {
    captured = { url, init };
    return { ok: true, status: 200, text: async () => '{"ok":true}' };
  };

  const res = await pushTenantSnapshotToN8n({
    syncUrl: 'https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync',
    syncSecret: 'secret-123',
    snapshot: { instanceName: 'ULTRA_DS3I', enabled: true },
    fetchImpl: fakeFetch,
  });

  assert.deepEqual(res, { synced: true, warning: null });
  assert.equal(captured.url, 'https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers['x-erp-sync-secret'], 'secret-123');
  assert.equal(JSON.parse(captured.init.body).instanceName, 'ULTRA_DS3I');
});

test('pushTenantSnapshotToN8n returns non-fatal warning on HTTP error or network failure', async () => {
  const errFetch = async () => ({
    ok: false,
    status: 401,
    text: async () => '{"error":"unauthorized"}',
  });

  const res401 = await pushTenantSnapshotToN8n({
    syncUrl: 'https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync',
    syncSecret: 'wrong',
    snapshot: { instanceName: 'ULTRA_DS3I' },
    fetchImpl: errFetch,
  });
  assert.equal(res401.synced, false);
  assert.ok(res401.warning.includes('401'));

  const throwFetch = async () => {
    throw new Error('ECONNREFUSED');
  };
  const resNet = await pushTenantSnapshotToN8n({
    syncUrl: 'https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync',
    syncSecret: 'sec',
    snapshot: { instanceName: 'ULTRA_DS3I' },
    fetchImpl: throwFetch,
  });
  assert.equal(resNet.synced, false);
  assert.ok(resNet.warning.includes('ECONNREFUSED'));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test functions/whatsapp/n8n-sync.test.cjs`
Expected: FAIL with `Cannot find module './n8n-sync'`

- [ ] **Step 3: Write minimal implementation**

Create `functions/whatsapp/n8n-sync.js`:

```javascript
const { normalizeBrWhatsappNumber } = require('./evolution-client');
const { normalizeAutoReplyConfig, normalizeAiAssistantConfig } = require('./ai-assistant');

// ----------------------------------------------------------------------

const DEFAULT_SYNC_TIMEOUT_MS = 8000;

function buildN8nTenantSnapshot({
  enterpriseId,
  enterprise = {},
  storeContext = {},
  nowIso = new Date().toISOString(),
}) {
  const wa = enterprise.whatsappIntegration || {};
  const onlineStore = enterprise.onlineStore || {};
  const instanceName = String(wa.instanceName || '').trim();
  const ownerAlertPhone = wa.ownerAlertPhone
    ? normalizeBrWhatsappNumber(wa.ownerAlertPhone)
    : '';

  return {
    enterpriseId: String(enterpriseId || ''),
    instanceName,
    enabled: wa.enabled !== false,
    storeName: String(storeContext.storeName || enterprise.tradeName || enterprise.name || 'Nossa Loja'),
    storeSlug: String(storeContext.slug || onlineStore.slug || '').trim(),
    catalogUrl: String(storeContext.catalogUrl || '').trim(),
    ownerAlertPhone,
    openingHours: Array.isArray(onlineStore.openingHours) ? onlineStore.openingHours : [],
    estimatedMinutes: Number(storeContext.estimatedMinutes || onlineStore.estimatedMinutes || 35),
    acceptDelivery: storeContext.acceptDelivery !== false,
    acceptPickup: storeContext.acceptPickup !== false,
    defaultDeliveryFee: Number(storeContext.defaultDeliveryFee || 0),
    paymentMethods: Array.isArray(storeContext.paymentMethods)
      ? storeContext.paymentMethods
      : ['pix', 'cash', 'credit_card', 'debit_card'],
    autoReply: normalizeAutoReplyConfig(wa.autoReply),
    aiAssistant: normalizeAiAssistantConfig(wa.aiAssistant),
    products: Array.isArray(storeContext.products) ? storeContext.products.slice(0, 40) : [],
    syncedAt: nowIso,
  };
}

async function pushTenantSnapshotToN8n({
  syncUrl,
  syncSecret,
  snapshot,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_SYNC_TIMEOUT_MS,
}) {
  const cleanUrl = String(syncUrl || '').trim();
  if (!cleanUrl || !/^https?:\/\/.+/i.test(cleanUrl)) {
    return { synced: false, warning: null };
  }
  if (!snapshot || !snapshot.instanceName) {
    return { synced: false, warning: 'Instância WhatsApp ainda não definida para sincronização.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (syncSecret) {
      headers['x-erp-sync-secret'] = String(syncSecret);
    }

    const res = await fetchImpl(cleanUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(snapshot),
      signal: controller.signal,
    });

    if (!res.ok) {
      const bodyPreview = await res.text().catch(() => '');
      return {
        synced: false,
        warning: `n8n retornou HTTP ${res.status}${bodyPreview ? `: ${bodyPreview.slice(0, 120)}` : ''}`,
      };
    }

    return { synced: true, warning: null };
  } catch (err) {
    const msg =
      err?.name === 'AbortError'
        ? `Timeout (${timeoutMs}ms) ao sincronizar com n8n.`
        : String(err?.message || 'Erro de rede ao sincronizar com n8n.');
    return { synced: false, warning: msg };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  buildN8nTenantSnapshot,
  pushTenantSnapshotToN8n,
};
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test functions/whatsapp/n8n-sync.test.cjs functions/whatsapp/ai-assistant.test.cjs`
Expected: PASS (all tests passing)

- [ ] **Step 5: Commit**

```bash
git add functions/whatsapp/n8n-sync.js functions/whatsapp/n8n-sync.test.cjs
git commit -m "feat(whatsapp): add n8n Redis tenant snapshot builder and push sync helper"
```

---

### Task 2: Integrar Push Sync e config n8n em `functions/whatsapp/whatsapp-service.js`

**Files:**
- Modify: `functions/whatsapp/whatsapp-service.js:23-35` (import `n8n-sync.js`)
- Modify: `functions/whatsapp/whatsapp-service.js:409-549` (`loadAiPlatformConfig`, `getAiPlatformStatus`, `updateAiPlatformConfig`)
- Modify: `functions/whatsapp/whatsapp-service.js:942-1010` (`saveEnterpriseWhatsappSettings`)
- Modify: `functions/whatsapp/whatsapp-service.js:1318-1389` (`enableWhatsappAttendanceWebhook`)

**Interfaces:**
- Consumes: `buildN8nTenantSnapshot`, `pushTenantSnapshotToN8n` de `./n8n-sync`.
- Produces:
  - `getAiPlatformStatus` / `updateAiPlatformConfig` retornam adicionalmente `n8nSyncWebhookUrl: string` e `n8nSyncSecretConfigured: boolean`.
  - `saveEnterpriseWhatsappSettings` retorna `{ saved: true, n8nSynced: boolean, n8nSyncWarning: string | null }`.
  - `enableWhatsappAttendanceWebhook` retorna `{ webhook, syncedToEvolution, syncWarning, n8nSynced: boolean, n8nSyncWarning: string | null }`.

- [ ] **Step 1: Importar helpers de `./n8n-sync` no topo de `functions/whatsapp/whatsapp-service.js`**

Adicionar logo após o `require('./ai-assistant')`:

```javascript
const { buildN8nTenantSnapshot, pushTenantSnapshotToN8n } = require('./n8n-sync');
```

- [ ] **Step 2: Estender `loadAiPlatformConfig`, `getAiPlatformStatus` e `updateAiPlatformConfig`**

Em `loadAiPlatformConfig`:
```javascript
  const n8nSyncWebhookUrl = String(
    data.n8nSyncWebhookUrl || process.env.N8N_WHATSAPP_SYNC_WEBHOOK_URL || ''
  ).trim();
  const n8nSyncSecret = String(
    data.n8nSyncSecret || process.env.N8N_WHATSAPP_SYNC_SECRET || ''
  ).trim();
```
E incluir no objeto `config`:
```javascript
    n8nSyncWebhookUrl,
    n8nSyncSecret,
    n8nSyncSecretConfigured: Boolean(n8nSyncSecret),
```

Em `getAiPlatformStatus`, retornar também:
```javascript
    n8nSyncWebhookUrl: cfg.n8nSyncWebhookUrl,
    n8nSyncSecretConfigured: cfg.n8nSyncSecretConfigured,
```

Em `updateAiPlatformConfig`, ler e validar:
```javascript
  const n8nSyncWebhookUrl =
    typeof request.data?.n8nSyncWebhookUrl === 'string'
      ? request.data.n8nSyncWebhookUrl.trim()
      : '';
  const n8nSyncSecretInput =
    typeof request.data?.n8nSyncSecret === 'string'
      ? request.data.n8nSyncSecret.trim()
      : '';

  if (n8nSyncWebhookUrl && !/^https?:\/\/.+/i.test(n8nSyncWebhookUrl)) {
    throw new HttpsError(
      'invalid-argument',
      'Informe uma URL válida (http:// ou https://) para o Webhook de Sync n8n.'
    );
  }
```
Preservar segredo anterior se input vazio:
```javascript
  const finalN8nSyncSecret = n8nSyncSecretInput || String(existing.n8nSyncSecret || '');
```
Gravar `n8nSyncWebhookUrl` + `n8nSyncSecret: finalN8nSyncSecret` em `platformSecrets/aiAssistant`, e `n8nSyncWebhookUrl` + `n8nSyncSecretConfigured: Boolean(finalN8nSyncSecret)` em `platformSettings/aiAssistant`, e retornar ambos no response.

- [ ] **Step 3: Criar `syncEnterpriseWhatsappToN8n(enterpriseId)` e acionar em `saveEnterpriseWhatsappSettings` e `enableWhatsappAttendanceWebhook`**

Adicionar helper antes de `saveEnterpriseWhatsappSettings`:

```javascript
async function syncEnterpriseWhatsappToN8n(enterpriseId) {
  try {
    const aiPlatform = await loadAiPlatformConfig();
    if (!aiPlatform.n8nSyncWebhookUrl) {
      return { n8nSynced: false, n8nSyncWarning: null };
    }
    const [entSnap, storeContext] = await Promise.all([
      db().doc(`enterprises/${enterpriseId}`).get(),
      loadStoreContext(enterpriseId, { bypassCache: true }),
    ]);
    if (!entSnap.exists) {
      return { n8nSynced: false, n8nSyncWarning: 'Empresa não encontrada para sync n8n.' };
    }
    const snapshot = buildN8nTenantSnapshot({
      enterpriseId,
      enterprise: entSnap.data() || {},
      storeContext,
      nowIso: nowIso(),
    });
    const res = await pushTenantSnapshotToN8n({
      syncUrl: aiPlatform.n8nSyncWebhookUrl,
      syncSecret: aiPlatform.n8nSyncSecret,
      snapshot,
    });
    return { n8nSynced: res.synced, n8nSyncWarning: res.warning };
  } catch (err) {
    return {
      n8nSynced: false,
      n8nSyncWarning: String(err?.message || 'Erro ao sincronizar com n8n'),
    };
  }
}
```

Em `saveEnterpriseWhatsappSettings`, após o `Promise.all(...)`:
```javascript
  const { n8nSynced, n8nSyncWarning } = await syncEnterpriseWhatsappToN8n(enterpriseId);
  return { saved: true, n8nSynced, n8nSyncWarning };
```

Em `enableWhatsappAttendanceWebhook`, após sincronizar com Evolution API:
```javascript
  const { n8nSynced, n8nSyncWarning } = await syncEnterpriseWhatsappToN8n(enterpriseId);
  return { webhook, syncedToEvolution, syncWarning, n8nSynced, n8nSyncWarning };
```

- [ ] **Step 4: Validar sintaxe e testes de `functions/whatsapp`**

Run: `node -c functions/whatsapp/whatsapp-service.js && node --test functions/whatsapp/*.test.cjs`
Expected: PASS (zero syntax errors, all tests passing)

- [ ] **Step 5: Commit**

```bash
git add functions/whatsapp/whatsapp-service.js
git commit -m "feat(whatsapp): push tenant config and catalog snapshot to n8n Redis on save"
```

---

### Task 3: Atualizar API Client e UI do ERP

**Files:**
- Modify: `src/api/firestore/whatsapp.ts:320-346, 451-502`
- Modify: `src/sections/platform/billing-settings/ai-assistant-settings-card.tsx:36-90, 174-205`
- Modify: `src/sections/account/account-whatsapp-view.tsx:285-325`

**Interfaces:**
- Consumes: retornos atualizados de `getAiPlatformStatus`, `updateAiPlatformConfig`, `saveEnterpriseWhatsappSettings` e `enableWhatsappAttendanceWebhook`.
- Produces: UI do Platform Admin para configurar `n8nSyncWebhookUrl` e `n8nSyncSecret`, e feedback de sync n8n em `/dashboard/account/whatsapp`.

- [ ] **Step 1: Atualizar tipos em `src/api/firestore/whatsapp.ts`**

1. Em `saveEnterpriseWhatsappSettingsCf`, atualizar tipo de retorno para:
```ts
Promise<{ saved: boolean; n8nSynced?: boolean; n8nSyncWarning?: string | null }>
```
2. Em `AiPlatformStatus`, adicionar:
```ts
  n8nSyncWebhookUrl: string;
  n8nSyncSecretConfigured: boolean;
```
3. Em `updateAiPlatformConfigCf`, adicionar inputs opcionais:
```ts
  n8nSyncWebhookUrl?: string;
  n8nSyncSecret?: string;
```
4. Em `enableWhatsappAttendanceWebhookCf`, adicionar ao retorno:
```ts
  n8nSynced?: boolean;
  n8nSyncWarning?: string | null;
```

- [ ] **Step 2: Adicionar campos de Sync n8n em `src/sections/platform/billing-settings/ai-assistant-settings-card.tsx`**

1. Estados:
```ts
  const [n8nSyncWebhookUrl, setN8nSyncWebhookUrl] = useState('');
  const [n8nSyncSecret, setN8nSyncSecret] = useState('');
  const [n8nSyncSecretConfigured, setN8nSyncSecretConfigured] = useState(false);
```
2. Em `load()`:
```ts
      if (res.n8nSyncWebhookUrl) setN8nSyncWebhookUrl(res.n8nSyncWebhookUrl);
      setN8nSyncSecretConfigured(Boolean(res.n8nSyncSecretConfigured));
```
3. Em `handleSave()`: enviar `n8nSyncWebhookUrl: n8nSyncWebhookUrl.trim()` e `n8nSyncSecret: n8nSyncSecret.trim() || undefined`, atualizar `setN8nSyncSecretConfigured(Boolean(res.n8nSyncSecretConfigured))` e limpar `setN8nSyncSecret('')`.
4. Renderizar bloco de 2 colunas logo abaixo de `inboundWebhookUrl` / `storefrontBaseUrl`:
```tsx
          <Box
            sx={{
              display: 'grid',
              gap: 2,
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' },
            }}
          >
            <TextField
              fullWidth
              label="URL de Sync n8n (Redis — custo zero Firebase)"
              placeholder="https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync"
              value={n8nSyncWebhookUrl}
              onChange={(e) => setN8nSyncWebhookUrl(e.target.value)}
              helperText="Recebe o snapshot da loja e cardápio ao salvar em /dashboard/account/whatsapp."
            />

            <TextField
              fullWidth
              type="password"
              label="Segredo de Sync n8n (x-erp-sync-secret)"
              placeholder={n8nSyncSecretConfigured ? '••••••••••••••••' : 'Defina um segredo'}
              value={n8nSyncSecret}
              onChange={(e) => setN8nSyncSecret(e.target.value)}
              helperText="Armazenado apenas em platformSecrets/aiAssistant."
            />
          </Box>
```

- [ ] **Step 3: Exibir feedback de sync n8n em `src/sections/account/account-whatsapp-view.tsx`**

Em `handleSaveSettings`:
```ts
      const res = await saveEnterpriseWhatsappSettingsCf(enterpriseId, {
        enabled,
        events,
        ownerAlertPhone: ownerAlertPhone.trim(),
        templates,
        autoReply,
        aiAssistant,
      });
      if (res.n8nSyncWarning) {
        toast.warning(`Configurações salvas, mas o sync n8n avisou: ${res.n8nSyncWarning}`);
      } else if (res.n8nSynced) {
        toast.success('Configurações salvas e sincronizadas no n8n (Redis)!');
      } else {
        toast.success('Configurações de WhatsApp salvas com sucesso!');
      }
```

Em `handleEnableInboundWebhook`:
```ts
      const res = await enableWhatsappAttendanceWebhookCf(enterpriseId);
      setWebhook(res.webhook);
      if (res.syncedToEvolution && !res.n8nSyncWarning) {
        toast.success(
          res.n8nSynced
            ? 'Webhook ativado na Evolution API e loja sincronizada no n8n (Redis)!'
            : 'Webhook de atendimento automático ativado na Evolution API!'
        );
      } else {
        toast.warning(
          res.syncWarning ||
            res.n8nSyncWarning ||
            'Webhook salvo no Firestore (verifique Evolution API / n8n).'
        );
      }
```

- [ ] **Step 4: Rodar gate obrigatório de qualidade (ESLint + TypeScript + Amplify)**

Run:
```bash
./node_modules/.bin/eslint --fix src/api/firestore/whatsapp.ts src/sections/platform/billing-settings/ai-assistant-settings-card.tsx src/sections/account/account-whatsapp-view.tsx
./node_modules/.bin/eslint --max-warnings=0 src/api/firestore/whatsapp.ts src/sections/platform/billing-settings/ai-assistant-settings-card.tsx src/sections/account/account-whatsapp-view.tsx
./node_modules/.bin/tsc --noEmit
yarn check:amplify --skip-build
```
Expected: 0 errors, 0 warnings, Amplify check OK.

- [ ] **Step 5: Commit**

```bash
git add src/api/firestore/whatsapp.ts src/sections/platform/billing-settings/ai-assistant-settings-card.tsx src/sections/account/account-whatsapp-view.tsx
git commit -m "feat(whatsapp): expose n8n Redis sync settings and save feedback in ERP UI"
```

---

### Task 4: Criar e publicar Workflow 1 no n8n — `ERP WhatsApp — Sync Tenant Redis`

**Artefato:** Workflow no n8n da DS3I (`user-n8n-mcp`)

- [ ] **Step 1: Consultar preferências, SDK reference e tipos de nós no n8n MCP**

Chamar via `CallDynamicTool` (`user-n8n-mcp`):
1. `get_user_preferences`
2. `get_workflow_sdk_reference`
3. `get_workflow_best_practices` (`technique: "list"` e webhooks/API)
4. `search_nodes` (`["webhook", "redis", "code", "if", "respond to webhook"]`)
5. `get_node_types` com os node IDs exatos retornados.

- [ ] **Step 2: Construir, validar e publicar `ERP WhatsApp — Sync Tenant Redis`**

Fluxo do workflow:
1. **Webhook (`POST`, path `erp-whatsapp-sync`, responseMode `responseNode`)**
2. **Code (`Validate Secret & Payload`)**:
   - Compara header `x-erp-sync-secret` com o segredo gerado (segredo forte de 32 chars hex salvo também para o Step da Task 6).
   - Valida `body.instanceName` não vazio.
   - Retorna `{ authorized: true, key: "erp:wa:tenant:" + instanceName, payloadJson: JSON.stringify(body), instanceName, syncedAt }`.
3. **IF (`Authorized?`)**:
   - `false` → **Respond to Webhook (`401` `{ ok: false, error: 'unauthorized' }`)**
   - `true` → **Redis SET (`SJo95oT81iWAd9MZ` — `Redis account (n8n - db1)`)** gravando `key` = `payloadJson` → **Respond to Webhook (`200` `{ ok: true, instanceName, syncedAt }`)**.
4. Validar com `validate_workflow`, criar com `create_workflow_from_code` e publicar com `publish_workflow`.

- [ ] **Step 3: Testar o endpoint `POST /webhook/erp-whatsapp-sync`**

Enviar request de teste (sem segredo → espera `401`; com segredo válido → espera `200 { ok: true }`).

---

### Task 5: Criar e publicar Workflow 2 no n8n — `ERP WhatsApp — Inbound AutoReply & IA Gemini`

**Artefato:** Workflow no n8n da DS3I (`user-n8n-mcp`)

- [ ] **Step 1: Consultar node types adicionais para Gemini e HTTP Request (Evolution API)**

Chamar `search_nodes` (`["google gemini", "http request"]`) e `get_node_types` para garantir parâmetros exatos da credencial `Google Gemini(PaLM) Api account` (`VEdFGKjVbptfrr6W`) e `Evolution API` (`oYAvmRCrIFJescew`).

- [ ] **Step 2: Construir, validar e publicar `ERP WhatsApp — Inbound AutoReply & IA Gemini`**

Fluxo do workflow:
1. **Webhook (`POST`, path `erp-whatsapp-inbound`, responseMode `onReceived`)** — responde `200 OK` imediato à Evolution API.
2. **Code (`Extract & Filter Inbound`)**:
   - Replica exatamente `extractInboundMessage` de `functions/whatsapp/ai-assistant.js`:
     - Aceita apenas `messages.upsert` / `MESSAGES_UPSERT`.
     - Rejeita `key.fromMe === true`, `@g.us`, `status@broadcast`, telefone < 10 dígitos e texto vazio.
     - Emite `{ instanceName, messageId, phone, pushName, text, dedupeKey, tenantKey, handoffKey, cooldownKey, insistKey, chatKey }`.
3. **Redis GET (`Check Dedupe`)** → **IF (`Not Duplicate`)** → **Redis SET (`Mark Dedupe`, TTL 300s)**.
4. **Redis GET (`Load Tenant Config`)** → **Code (`Parse Tenant & Check Enabled`)** → **IF (`Attendance Active`)**.
5. **Redis GET (`Check Handoff`)** → **IF (`Not Paused`)**.
6. **Switch / IF (`AI Assistant Enabled?`)**:
   - **Caminho A (`aiAssistant.enabled === true`):**
     - **Redis GET (`Load Insistence Count`)** + **Code (`Evaluate Handoff`)**:
       - Se `shouldHandoff`: **Redis SET (`Set Handoff Pause`, TTL `handoffPauseMinutes * 60`)** + **HTTP Request (`Evolution Send Handoff to Customer`)** + (se `ownerAlertPhone`) **HTTP Request (`Evolution Alert Owner`)**.
       - Se não: **Redis GET (`Load Chat History`)** → **Code (`Build Gemini Prompt & Open Status UTC-3`)** → **Google Gemini (`gemini-2.5-flash`, `maxOutputTokens: 320`, `onError: continueErrorOutput`)**:
         - Sucesso → **Code (`Format AI Reply & Next History`)**
         - Erro → **Code (`Build Deterministic Fallback Reply`)**
         - Ambos convergem para **Redis SET (`Save Chat History`, TTL 14400s)** → **HTTP Request (`Evolution Send Text` → `https://evo.ds3i.com.br/message/sendText/{instanceName}` com credencial `oYAvmRCrIFJescew`)**.
   - **Caminho B (`aiAssistant.enabled === false && autoReply.enabled === true`):**
     - **Code (`Check Store Hours UTC-3 & Render AutoReply`)** → **IF (`Should Send`)** → **Redis GET (`Check Cooldown`)** → **IF (`Not in Cooldown`)** → **Redis SET (`Set Cooldown`, TTL `cooldownHours * 3600`)** → **HTTP Request (`Evolution Send AutoReply Text`)**.
7. Validar com `validate_workflow`, criar com `create_workflow_from_code` e publicar com `publish_workflow`.

---

### Task 6: Deploy Cloud Functions & Validação End-to-End na conta `DS3I Desenvolvimento`

- [ ] **Step 1: Deploy apenas das Cloud Functions alteradas (se necessário)**

Run: `firebase deploy --only functions:getAiPlatformStatus,functions:updateAiPlatformConfig,functions:saveEnterpriseWhatsappSettings,functions:enableWhatsappAttendanceWebhook --project checkout-shop-b5bb3`
Expected: Deploy concluído com sucesso.

- [ ] **Step 2: Configurar Platform Admin e conta `DS3I Desenvolvimento`**

1. No Platform Admin → Configurações de Cobrança → IA da Plataforma:
   - `inboundWebhookUrl`: `https://webhook.ds3i.com.br/webhook/erp-whatsapp-inbound`
   - `n8nSyncWebhookUrl`: `https://webhook.ds3i.com.br/webhook/erp-whatsapp-sync`
   - `n8nSyncSecret`: segredo configurado no Workflow 1
2. Em `/dashboard/account/whatsapp` (empresa `DS3I Desenvolvimento`):
   - Confirmar instância conectada (`open`).
   - Clicar em **Ativar webhook automático** (sincroniza `MESSAGES_UPSERT` na Evolution API + envia snapshot inicial para o Redis).
   - Ativar **Auto-resposta (Cardápio Online)** e clicar em **Salvar auto-resposta** → confirmar toast de sync no n8n/Redis.

- [ ] **Step 3: Validação real — Auto-resposta rápida + Atendente IA + Canal de Venda**

1. **Auto-resposta rápida:** enviar mensagem real no WhatsApp → verificar resposta em < 1s com link `/p/:slug`, verificar cooldown na 2ª mensagem e confirmar 0 execuções de `whatsappInboundWebhook` no Firebase.
2. **Atendente IA (Gemini):** ativar **Atendente IA** em `/dashboard/account/whatsapp`, salvar e testar no WhatsApp real (*"O que vocês recomendam?"*, *"Vocês estão abertos agora?"*, *"Quero fazer um pedido"*, *"Quero falar com atendente"*).
3. **Canal de Venda completo:** clicar no link `/p/:slug` recebido no WhatsApp, fechar um pedido de teste na vitrine pública, validar entrada no Kanban `/dashboard/pos/online-orders` e validar o retorno das notificações de status no WhatsApp.
