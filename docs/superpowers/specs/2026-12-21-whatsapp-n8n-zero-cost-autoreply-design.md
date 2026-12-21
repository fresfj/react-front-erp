# Design Spec — WhatsApp Auto-resposta Rápida & Atendente IA no n8n + Redis (Custo Zero Firebase)

**Data:** 2026-12-21
**Tenant piloto de validação:** DS3I Desenvolvimento (`/dashboard/account/whatsapp`)
**Complementa:** `docs/superpowers/specs/2026-12-19-whatsapp-autoreply-ai-assistant-design.md`

---

## 1. Problema e Objetivos

Na implementação anterior (`2026-12-19`), o webhook receptor de mensagens recebidas (`whatsappInboundWebhook`) foi desenhado como Firebase Cloud Function v2 (`onRequest`). Nesse modelo, cada evento `MESSAGES_UPSERT` (inclusive mensagens ignoradas como `fromMe`, grupos e status) dispara uma invocação de Cloud Function, sofre cold start e executa múltiplas leituras e escritas no Firestore (`whatsappInstances`, `enterprises`, `platformSecrets`, `whatsappSessions`, `products` e `whatsappLogs`).

### Objetivos

1. **Custo zero no Firebase no fluxo receptivo (inbound):** mover 100% do recebimento de `MESSAGES_UPSERT`, auto-resposta rápida e Atendente IA para a instância **n8n da DS3I** (`webhook.ds3i.com.br`) + **Redis (`db1`)**.
2. **Auto-resposta rápida para fechamento de pedido:** responder em menos de 1 segundo com o link do cardápio online (`/p/:slug`) para o cliente montar e concluir o pedido no canal Online.
3. **Atendente IA da Loja com Google Gemini no n8n:** usar a credencial `Google Gemini(PaLM) Api account` já configurada no n8n, com memória curta no Redis, recomendações baseadas no catálogo real sincronizado e transferência para humano com pausa e alerta.
4. **Multi-tenant com Push Sync do ERP:** ao salvar configurações em `/dashboard/account/whatsapp` (ou ativar o webhook automático), o ERP envia um snapshot leve do tenant para o n8n gravar no Redis.
5. **Validação ponta a ponta na conta `DS3I Desenvolvimento`:** testar auto-resposta rápida, cooldown, Atendente IA (recomendações, horário, link do cardápio, handoff humano) e fechamento completo de pedido em `/p/:slug` → Kanban `/dashboard/pos/online-orders` → notificações de status no WhatsApp.

---

## 2. Arquitetura e Componentes

### 2.1 Infraestrutura n8n (`webhook.ds3i.com.br`)

Credenciais já existentes na instância n8n da DS3I a serem reutilizadas:
- **Redis:** `Redis account (n8n - db1)` (ID `SJo95oT81iWAd9MZ`) — isola as chaves do ERP no `db1`.
- **Evolution API:** `Evolution API` (`httpHeaderAuth`, ID `oYAvmRCrIFJescew`) ou `Evolution account` (`evolutionApi`, ID `CSL18dSaMMpVeKIj`).
- **LLM (Atendente IA):** `Google Gemini(PaLM) Api account` (`googlePalmApi`, ID `VEdFGKjVbptfrr6W`).

#### Workflow 1 — `ERP WhatsApp — Sync Tenant Redis`
- **Trigger:** `POST /webhook/erp-whatsapp-sync`
- **Autenticação:** valida header `x-erp-sync-secret` contra o segredo configurado no workflow. Se inválido, responde `401 { ok: false, error: 'unauthorized' }`.
- **Validação:** exige `instanceName` não vazio.
- **Persistência Redis:** grava JSON em `erp:wa:tenant:{instanceName}` (sem TTL, sobrescrito a cada sync) e responde `200 { ok: true, instanceName, syncedAt }`.

#### Workflow 2 — `ERP WhatsApp — Inbound AutoReply & IA Gemini`
- **Trigger:** `POST /webhook/erp-whatsapp-inbound` (configurado na Evolution API com evento `MESSAGES_UPSERT`).
- **Etapas:**
  1. **Filtro rápido (Code node):** valida evento `messages.upsert` / `MESSAGES_UPSERT`; rejeita `key.fromMe === true`, `remoteJid` terminado em `@g.us` ou igual a `status@broadcast`, telefones com menos de 10 dígitos e payloads sem texto extraível (`conversation`, `extendedTextMessage.text`, `imageMessage.caption`, `buttonsResponseMessage.selectedDisplayText`, `listResponseMessage.title`).
  2. **Deduplicação Redis:** consulta `erp:wa:dedupe:{instanceName}:{messageId}`. Se existir, encerra; senão grava `"1"` com TTL `300s`.
  3. **Leitura do tenant no Redis:** busca `erp:wa:tenant:{instanceName}`. Se não existir, ou `enabled === false`, ou `!autoReply.enabled && !aiAssistant.enabled`, encerra.
  4. **Verificação de handoff ativo:** consulta `erp:wa:handoff:{instanceName}:{phone}`. Se existir, encerra silenciosamente (atendente humano assumiu).
  5. **Roteamento:**
     - **Caminho A (`aiAssistant.enabled === true`):**
       - Avalia intenção de atendimento humano (`HUMAN_INTENT_REGEX` + `humanHandoffMode`: `never`, `on_request`, `on_insistence` com contador `erp:wa:insist:{instanceName}:{phone}`, TTL `1800s`).
       - Se disparar handoff: grava `erp:wa:handoff:{instanceName}:{phone}` com TTL `handoffPauseMinutes * 60s`, limpa contador de insistência, envia mensagem educada ao cliente via Evolution API e dispara alerta para `ownerAlertPhone` (quando configurado).
       - Caso contrário: lê histórico curto de `erp:wa:chat:{instanceName}:{phone}` (até 6 mensagens, TTL `14400s`), calcula status aberto/fechado a partir de `openingHours` em fuso `America/Sao_Paulo` (UTC-3), monta o system prompt com personalidade + catálogo real + taxas + link `/p/:slug`, chama **Google Gemini** (`gemini-2.5-flash`, `maxOutputTokens: 320`), atualiza `erp:wa:chat:...` e envia resposta via Evolution API.
       - **Fallback obrigatório:** se a chamada ao Gemini falhar ou der timeout, gera resposta determinística (usando o catálogo e o template da auto-resposta com o link `/p/:slug`) e envia normalmente — o cliente nunca fica sem resposta.
     - **Caminho B (`aiAssistant.enabled === false && autoReply.enabled === true`):**
       - Avalia status aberto/fechado em fuso `America/Sao_Paulo` (UTC-3). Se `onlyWhenStoreClosed === true` e loja estiver aberta, encerra.
       - Verifica `erp:wa:cooldown:{instanceName}:{phone}`. Se existir, encerra.
       - Renderiza `messageTemplate` substituindo `{{loja}}`, `{{link}}` e `{{horario}}`.
       - Grava `erp:wa:cooldown:{instanceName}:{phone}` com TTL `cooldownHours * 3600s` e envia via Evolution API (`POST /message/sendText/{instanceName}`).

---

### 2.2 Esquema de Chaves Redis (`db1`)

| Chave | Valor | TTL | Finalidade |
|---|---|---|---|
| `erp:wa:tenant:{instanceName}` | JSON do snapshot do tenant | Persistente | Config de auto-resposta, Atendente IA, loja, horários e top 40 produtos online |
| `erp:wa:dedupe:{instanceName}:{messageId}` | `"1"` | `300s` | Evita responder duas vezes ao mesmo `messageId` |
| `erp:wa:cooldown:{instanceName}:{phone}` | ISO timestamp | `cooldownHours * 3600s` | Intervalo mínimo da auto-resposta por cliente |
| `erp:wa:handoff:{instanceName}:{phone}` | `"1"` | `handoffPauseMinutes * 60s` | Pausa da IA após transferência para atendente humano |
| `erp:wa:insist:{instanceName}:{phone}` | Número inteiro | `1800s` | Contador de insistência para modo `on_insistence` (>= 2) |
| `erp:wa:chat:{instanceName}:{phone}` | JSON array (max 6 itens) | `14400s` | Memória curta da conversa do Atendente IA |

---

### 2.3 Contrato do Payload de Push Sync (`ERP → n8n`)

```json
{
  "enterpriseId": "string",
  "instanceName": "ULTRA_DS3I_DESENVOLVIMENTO",
  "enabled": true,
  "storeName": "DS3I Desenvolvimento",
  "storeSlug": "ds3i",
  "catalogUrl": "https://app.ds3i.com.br/p/ds3i",
  "ownerAlertPhone": "5591999990000",
  "openingHours": [
    { "day": 1, "open": "08:00", "close": "18:00", "closed": false }
  ],
  "estimatedMinutes": 35,
  "acceptDelivery": true,
  "acceptPickup": true,
  "defaultDeliveryFee": 0,
  "paymentMethods": ["pix", "cash", "credit_card", "debit_card"],
  "autoReply": {
    "enabled": true,
    "cooldownHours": 6,
    "onlyWhenStoreClosed": false,
    "messageTemplate": "Olá! ..."
  },
  "aiAssistant": {
    "enabled": false,
    "assistantName": "Atendente Virtual",
    "responseStyle": "direct",
    "tone": "friendly",
    "emojiUsage": "moderate",
    "useAdvancedPrompt": false,
    "customInstructions": "",
    "orderAction": "send_catalog_link",
    "humanHandoffMode": "on_insistence",
    "handoffPauseMinutes": 30,
    "catalogLinkMode": "first_and_on_request",
    "fixedOpeningMessage": ""
  },
  "products": [
    {
      "name": "Produto Exemplo",
      "category": "Categoria",
      "price": 25.0,
      "description": "Descrição curta"
    }
  ],
  "syncedAt": "2026-12-21T21:30:00.000Z"
}
```

---

### 2.4 Ajustes no ERP (`functions/` e `src/`)

1. **`functions/whatsapp/whatsapp-service.js`:**
   - Estender `loadAiPlatformConfig`, `getAiPlatformStatus` e `updateAiPlatformConfig` com:
     - `n8nSyncWebhookUrl` (validado como `http://` ou `https://` quando preenchido)
     - `n8nSyncSecret` (gravado apenas em `platformSecrets/aiAssistant`; retornado ao client apenas como `n8nSyncSecretConfigured: boolean`).
   - Adicionar helper `syncEnterpriseWhatsappToN8n(enterpriseId)`:
     - Monta o snapshot usando `loadStoreContext(enterpriseId, { bypassCache: true })` + dados de `enterprises/{enterpriseId}` (`whatsappIntegration`, `onlineStore.openingHours`).
     - Executa `fetch(n8nSyncWebhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-erp-sync-secret': n8nSyncSecret }, body })` com `AbortController` de `8000ms`.
     - Não lança erro fatal: retorna `{ synced: boolean, warning: string | null }`.
   - Chamar `syncEnterpriseWhatsappToN8n(enterpriseId)` ao final de:
     - `saveEnterpriseWhatsappSettings` (retornando `{ saved: true, n8nSynced, n8nSyncWarning }`).
     - `enableWhatsappAttendanceWebhook` (retornando `{ webhook, syncedToEvolution, syncWarning, n8nSynced, n8nSyncWarning }`).
2. **`src/api/firestore/whatsapp.ts`:**
   - Adicionar `n8nSyncWebhookUrl`, `n8nSyncSecret` (input opcional) e `n8nSyncSecretConfigured` (status) aos tipos de `AiPlatformStatusResponse` e `updateAiPlatformConfigCf`.
   - Adicionar `n8nSynced?: boolean` e `n8nSyncWarning?: string | null` nos retornos de `saveEnterpriseWhatsappSettingsCf` e `enableWhatsappAttendanceWebhookCf`.
3. **`src/sections/platform/billing-settings/ai-assistant-settings-card.tsx`:**
   - Adicionar campos para `URL de Sync n8n (Redis)` e `Segredo de Sync n8n (x-erp-sync-secret)` no card global de IA da Plataforma.
4. **`src/sections/account/account-whatsapp-view.tsx`:**
   - Exibir feedback claro (`toast.success` / `toast.warning`) após salvar configurações ou ativar o webhook automático, informando se o snapshot foi sincronizado no n8n/Redis.
   - Sem alteração na lógica do Simulador de Conversa ao Vivo (`WhatsappAiAssistantCard`), que continua disponível para testar rascunhos antes de salvar.

---

## 3. Segurança, Custos e Tratamento de Erros

- **Zero custo Firebase no inbound:** o webhook da Evolution API (`MESSAGES_UPSERT`) aponta exclusivamente para `https://webhook.ds3i.com.br/webhook/erp-whatsapp-inbound`. A Cloud Function `whatsappInboundWebhook` permanece no código apenas por compatibilidade legada e não recebe tráfego.
- **Segurança do Push Sync:** `x-erp-sync-secret` é armazenado exclusivamente em `platformSecrets/aiAssistant` (inacessível ao client) e verificado no primeiro nó do workflow de sync no n8n.
- **Anti-loop:** bloqueio estrito de `key.fromMe === true`, grupos `@g.us`, `status@broadcast` e deduplicação por `messageId` no Redis.
- **Resiliência:**
  - Se o n8n estiver fora do ar durante o clique em **Salvar** no ERP, o Firestore salva normalmente e a UI exibe um aviso para re-sincronizar depois.
  - Se o Gemini falhar ou demorar durante o atendimento no WhatsApp, o n8n envia automaticamente o fallback determinístico com o link `/p/:slug`.

---

## 4. Plano de Validação End-to-End (`DS3I Desenvolvimento`)

1. **Verificação de código e build:**
   - `node --test functions/whatsapp/ai-assistant.test.cjs`
   - `./node_modules/.bin/eslint --fix <arquivos>` + `./node_modules/.bin/eslint --max-warnings=0 <arquivos>`
   - `./node_modules/.bin/tsc --noEmit`
   - `yarn check:amplify --skip-build`
2. **Setup n8n:** publicar `ERP WhatsApp — Sync Tenant Redis` e `ERP WhatsApp — Inbound AutoReply & IA Gemini` e validar execução via `POST /webhook/erp-whatsapp-sync`.
3. **Configuração na conta `DS3I Desenvolvimento`:**
   - Configurar `inboundWebhookUrl`, `n8nSyncWebhookUrl` e `n8nSyncSecret` no Platform Admin.
   - Em `/dashboard/account/whatsapp`, confirmar instância conectada, clicar em **Ativar webhook automático** (apontando `MESSAGES_UPSERT` para o n8n) e salvar **Auto-resposta**.
4. **Teste 1 — Auto-resposta rápida (custo zero Firebase):**
   - Enviar mensagem real para o WhatsApp conectado da `DS3I Desenvolvimento`.
   - Verificar resposta recebida em < 1s com link `/p/:slug`.
   - Enviar 2ª mensagem dentro do cooldown e verificar que não repete a auto-resposta.
   - Confirmar 0 execuções em `whatsappInboundWebhook` no Firebase.
5. **Teste 2 — Atendente IA da Loja (Gemini via n8n):**
   - Ativar **Atendente IA** em `/dashboard/account/whatsapp` e salvar (sync Redis).
   - Enviar no WhatsApp: *"O que vocês recomendam?"*, *"Vocês estão abertos agora?"*, *"Quero fazer um pedido"* e *"Quero falar com um atendente"*.
   - Validar recomendações reais do catálogo, envio do link `/p/:slug`, pausa por handoff no Redis e alerta no `ownerAlertPhone`.
6. **Teste 3 — Fechamento de pedido no Canal de Venda:**
   - Abrir o link `/p/:slug` recebido no WhatsApp, concluir um pedido de teste na vitrine pública.
   - Validar entrada no Kanban `/dashboard/pos/online-orders` e avanço de status disparando as notificações de retorno no WhatsApp do cliente.
