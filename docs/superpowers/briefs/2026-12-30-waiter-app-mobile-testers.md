# Mobile Testers Brief — App do Garçom

**Data:** 2026-12-30
**Versão do build:** EAS Preview (development client)
**Plataformas:** Android e iOS
**Repo:** `app/` neste repositório

---

## Objetivo

Validar os 8 objetivos de aceitação do App do Garçom (spec §16) em dispositivo físico ou emulador com build EAS.

---

## Como obter o build

1. Instale o Expo Go ou o **Expo Dev Client** gerado pelo EAS (perfil `preview`).
2. Leia o QR Code gerado por `npx eas build --profile preview --platform android` (ou `ios`).
3. Instale o APK / IPA no dispositivo.

---

## Pré-requisitos

- Conta Firebase com `enterpriseId` e `role` adequado atribuídos via Cloud Functions (`setMemberClaims`).
- Pelo menos um usuário com permissão `tables`, um **sem** `tables`, e um com `pos`.
- Um caixa aberto (abrir no ERP web em `/dashboard/cash`).
- Pelo menos uma mesa cadastrada no ERP web.
- Mínimo um produto ativo no cardápio.

> **Nota sobre login:** `/auth` no browser é a rota **web** do ERP (SPA Vite no Amplify). A tela de login do App do Garçom é a **tela de login nativa do Expo** (`app/src/app/login.tsx`). São entradas separadas; use sempre o app instalado.

---

## 8 Objetivos a verificar

### 1. Login com `tables`
- Faça login no app com um usuário que tenha `role: 'operador'` e permissão `tables`.
- **Esperado:** o app abre na aba Mesas, mostrando as mesas da loja correta (`enterpriseId`).

### 2. Ver apenas as mesas desta loja
- Confirme que apenas mesas com o `enterpriseId` do usuário autenticado aparecem.
- **Esperado:** nenhuma mesa de outra loja é exibida.

### 3. Abrir comanda, adicionar item, enviar para a cozinha
- Toque em uma mesa disponível → Abrir Comanda (nome obrigatório).
- Adicione um item do cardápio ao carrinho e toque **Enviar para cozinha**.
- **Esperado:** o pedido aparece no Kanban web (`/dashboard/pos/tables`) com `fulfillmentStatus: 'preparing'`.

### 4. Receber cópia do alerta
- Com o app aberto, dispare um alerta de mesa pelo ERP web (ex.: chamar garçom).
- **Esperado:** o app vibra, exibe banner em foreground; em background/tela bloqueada, exibe notificação do sistema. Toque na notificação abre a mesa pelo `tableId`.

### 5. Fechar comanda com PIX
- Acesse a comanda aberta → Fechar Comanda → selecione pagamento **PIX** (com ou sem taxa de 10%).
- **Esperado:** a comanda fecha, a venda é gravada com `channel: 'table'` no Firestore, e o caixa acusa o valor.

### 6. Venda PDV com código de barras (apenas usuário com `pos`)
- Com usuário que tem `pos` e `batches_read` (ou `admin`/`gestor`): acesse a aba **PDV**.
- Leia o código de barras de um produto com lote ativo.
- Finalize a venda.
- **Esperado:** `channel: 'pos'`, estoque deduzido, lote FIFO respeitado.
- **Visibilidade da aba:** A aba PDV aparece **somente** quando o usuário tem `pos` + `batches_read` **ou** é `admin`/`gestor`. Usuários `operador` sem essas permissões **não verão** a aba.

### 7. Usuário bloqueado sem `tables`
- Faça login com um usuário `operador` **sem** a permissão `tables`.
- **Esperado:** o app exibe a tela de bloqueio (sem acesso ao salão).

### 8. Faixa de caixa fechado
- Feche o caixa no ERP web (`/dashboard/cash`).
- Volte ao app (ou abra com caixa fechado).
- **Esperado:** faixa fixa no topo das abas Mesas e PDV indicando caixa fechado; ações de gravar ficam desabilitadas (botões desabilitados ou toast de bloqueio).

---

## Regras de reporte

- **Achados de agente são não-bloqueantes para CI.** Um achado neste brief não falha o pipeline automaticamente.
- **Bug confirmado por testador vira correção:** registre no issue tracker com reprodução, dispositivo, versão do build e screenshot/gravação.
- Para cada objetivo, registre: `PASS`, `FAIL` (com descrição) ou `BLOQUEADO` (com motivo).

---

## Itens fora de escopo nesta fatia

- Abertura ou fechamento de caixa pelo app (use o ERP web).
- Impressão térmica pelo celular.
- Submissão para App Store / Google Play.
- Cadastro de mesas, QR Code de mesa, bloqueio/liberação de mesa pelo app.
