# Design: PDV — leitura por câmera, cache do catálogo e faixa da sessão

**Date:** 2026-12-29  
**Status:** Draft — aguardando revisão do usuário  
**Routes:** `/dashboard/pos` e `/pos/terminal` (`PosCheckoutView`)  
**Approach:** Peças isoladas no PDV atual (Approach 2)

## 1. Context

`/dashboard/pos` e `/pos/terminal` renderizam a mesma `PosCheckoutView`. Hoje o código entra por digitação de EAN/SKU + Enter. O botão **Catálogo** abre `ProductListDialog`. O `Dialog` desmonta ao fechar, então as imagens recarregam a cada abertura. `loadData` chama `listProducts` a cada visita. Adicionar produto não emite bip. O caixa aberto só aparece como alerta quando está fechado. `handleQtyChange` impede quantidade menor que 1; remover linha usa o botão de lixeira.

O cartão fidelidade já usa `BarcodeDetector` só para QR e só quando a API existe. iPhone Safari em geral não expõe `BarcodeDetector`.

Referência visual aprovada: modal **Scan to bill** (câmera, faixa de leitura, campo manual, lista com +/−, totais, **Pronto**). O PDV Minimals permanece no layout atual; só entram botão, modal, cache, clique, bip e faixa.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Destino da leitura | Entra no carrinho na hora **e** aparece na lista do modal. **Pronto** só fecha o modal. |
| Complementos | Se ainda não existe linha daquele `productId` no carrinho, a leitura abre o diálogo. Se já existe, +1 na linha mais recente desse produto, com as opções já gravadas nela. Cancelar o diálogo não adiciona. |
| Código desconhecido | Bip de erro, toast com o código, câmera segue. |
| Mesmo código na câmera | Só soma de novo depois de o código sumir da lente **ou** após 1500 ms. |
| Aparelhos | iPhone, Android e PC. `BarcodeDetector` quando existir; senão `@zxing/browser`. |
| Faixa da sessão | Quantidade e total das vendas `completed` da sessão aberta, canais `pos` + `online` + `table`. Sem fundo e sem valor de gaveta. |
| Olho | Valores ocultos por padrão. Preferência salva neste aparelho (`localStorage`). |
| Cache | IndexedDB de produtos + Cache API das imagens. Abre com o último snapshot e revalida em segundo plano. |
| Layout PDV | Botão **Escanear** ao lado de **Catálogo**. Faixa da sessão acima do campo de bipar. |
| Catálogo | Tile afunda e volta no toque. Bip em todo produto adicionado. |
| Implementação | Peças isoladas; checkout, FIFO e pagamento permanecem. |

## 3. Goals

1. Operador lê código de barras pela câmera do celular ou do PC e o produto entra no cupom com o mesmo bip de adicionar.
2. Catálogo rápido abre com produtos e imagens já em cache neste aparelho.
3. Toque no produto do catálogo tem efeito de botão pressionado.
4. Operador vê quantidade e total de vendas da sessão, com opção de ocultar.

## 4. Non-goals

- Redesign da tela no visual da referência
- Exibir fundo inicial, gaveta esperada ou totais por meio de pagamento
- Cadastro rápido de produto quando o código não existe
- Alterar mesas, cozinha, vitrine pública ou lista de vendas
- Trocar o leitor USB/Bluetooth do campo de bipar atual
- Mostrar valores da faixa para furar o fechamento cego

## 5. Architecture

`PosCheckoutView` continua dona do carrinho, lotes FIFO e `handleAddProduct`.

| Unidade | Arquivo | Faz | Depende de |
|---------|---------|-----|------------|
| Lookup + debounce | `src/sections/pos/pos-barcode-lookup.ts` | Normaliza código, acha produto ativo por EAN ou SKU, decide se a leitura repetida vale | catálogo em memória |
| Bip | `src/sections/pos/pos-scan-audio.ts` | Bip curto de sucesso e bip grave de erro; unlock no primeiro gesto | Web Audio |
| Cache | `src/sections/pos/pos-catalog-cache.ts` | Snapshot IndexedDB por `enterpriseId`; prefetch de `imageUrl` na Cache API | `listProducts` |
| Scanner | `src/sections/pos/pos-barcode-scan-dialog.tsx` | Câmera, campo manual, lista = carrinho, +/−, limpar, Pronto | lookup, áudio, callbacks do checkout |
| Faixa | `src/sections/pos/pos-session-sales-strip.tsx` | Olho + quantidade/total; máscara quando oculto | vendas da sessão, `localStorage` |
| Catálogo | `src/sections/pos/product-list-dialog.tsx` | `keepMounted`, imagens em cache, pressionar/soltar, bip via callback | produtos já hidratados |

i18n novo em `src/locales/langs/{pt,en,es}/common.json` sob `pos.*`.

Dependência nova: `@zxing/browser`. Depois de adicionar, rodar `yarn check:amplify` porque o lockfile e o install do Amplify mudam.

## 6. UI

### 6.1 PDV

Ordem vertical:

1. Faixa da sessão
2. Card atual: campo bipar + **Escanear** + **Catálogo (N)**
3. Carrinho e pagamento como hoje

**Escanear** usa ícone de código de barras / câmera. Abre o modal. Funciona nas duas rotas, inclusive focus/standalone.

Campo de bipar atual permanece. Enter continua adicionando o primeiro filtrado.

### 6.2 Modal de leitura

Espelha a referência, em português e no tema Minimals:

- Título **Escanear para o cupom**
- Texto: leituras entram neste cupom; leitor USB ou Bluetooth segue válido
- Preview da câmera com cantos e linha de leitura
- Campo **Digite ou leia o código** + **Usar**
- Lista **Itens (N)** ligada ao carrinho do PDV: nome, preço unitário, − qty +, total da linha
- **Limpar tudo** com `ConfirmDialog`
- Totais: quantidade de itens e valor
- **Pronto — voltar ao caixa** fecha o modal
- X e backdrop fecham e param a câmera

Lista vazia: texto para ler um produto.

No celular o modal sobe de baixo (`max-height` ~92dvh). No desktop fica centralizado, largura ~md.

### 6.3 Catálogo

`ProductListDialog` usa `keepMounted`. Tiles:

- `:active` / pressionar: `translateY(3px) scale(0.97)` + sombra interna
- soltar: volta em ~150 ms
- produto sem complementos: bip + entra no carrinho (toast de sucesso atual permanece)
- produto com complementos: abre o diálogo atual; bip só ao confirmar

Imagem: URL já vista sai do cache do navegador; placeholder se falhar.

### 6.4 Faixa da sessão

Acima do campo de bipar.

- Ícone `solar:eye-closed-bold` quando oculto; `solar:eye-bold` quando visível
- Oculto: `••••` no lugar de quantidade e total
- Visível: **Vendas da sessão** = N; **Total vendido** = soma dos `total` das vendas `completed`
- Caixa fechado: texto de caixa fechado, sem números
- Sem sessão carregada ainda: skeleton curto, sem bloquear o PDV

Chave `localStorage`: `pos.sessionStrip.visible` (`0` padrão / `1`).

## 7. Data flow

### 7.1 Catálogo

1. Com `enterpriseId`, ler snapshot IndexedDB e hidratar `products` na hora, se existir.
2. Em paralelo, `listProducts` + lotes + complementos + caixa, como hoje.
3. Gravar produtos ativos no IndexedDB.
4. Prefetch das `imageUrl` na Cache API (`pos-catalog-images-v1`).
5. Falha de rede com snapshot: manter cache e toast de aviso, sem esvaziar o catálogo.
6. Sem snapshot e sem rede: toast de erro atual.

`useEnterpriseProductsStore` das mesas não muda nesta fatia. O PDV ganha cache próprio em disco porque hoje recarrega a lista a cada montagem.

### 7.2 Leitura

1. Código vem da câmera, do campo **Usar** ou do leitor USB com o modal aberto.
2. `normalizeBarcode`: trim; EAN compara dígitos; SKU compara case-insensitive.
3. Match: `product.ean` ou `product.sku` de produto `active`.
4. Debounce da câmera: ignorar o mesmo código enquanto estiver contínuo na lente; aceitar de novo após ausência ou 1500 ms.
5. Sem match: bip de erro + toast `Código {code} não encontrado`.
6. Match sem complementos: `handleAddProduct` qty 1 + bip de sucesso.
7. Match com complementos e ainda não há linha daquele `productId` no carrinho: pausar câmera, abrir `PosProductComplementsDialog`. Confirmar adiciona. Cancelar não adiciona. Câmera retoma.
8. Match com complementos e já existe linha desse `productId`: +1 na linha mais recente desse produto, repetindo `complements` e `notes` dessa linha, sem reabrir o diálogo.
9. USB no modal: o leitor entrega o código + Enter no campo manual; mesmo lookup.

Leitor USB com o modal fechado continua no campo de bipar atual.

### 7.3 Carrinho no modal

- + chama o mesmo incremento do carrinho
- − com qty > 1 decrementa
- − com qty = 1 remove a linha (o incrementador atual do carrinho não desce abaixo de 1; no modal, − em 1 remove)
- **Limpar tudo** confirmado zera o carrinho do PDV, desconto e fidelidade, igual ao **Limpar carrinho** atual

### 7.4 Faixa da sessão

1. `listSales(enterpriseId)` (Firestore já persiste em IndexedDB).
2. Filtrar `status === 'completed'` e sessão aberta com a mesma regra de `/dashboard/cash`: `cashSessionId === openSession.id` **ou** (`cashSessionId` ausente **e** `createdAt >= openedAt`).
3. Quantidade = número de vendas; total = soma de `sale.total`.
4. Recarregar depois de `createSale` bem-sucedido.
5. Falha ao listar: faixa sem números; venda segue.

Canceladas não entram.

## 8. Camera

Formatos: `ean_13`, `ean_8`, `upc_a`, `upc_e`, `code_128`, `code_39`. QR de produto fora desta fatia.

Preferir câmera traseira (`facingMode: 'environment'`). Sem device traseiro, usar a disponível.

`getUserMedia` só em contexto seguro (HTTPS ou localhost). Preview: `playsInline`, `muted`, `autoPlay`.

Ao fechar o modal: `stop` em todas as tracks, limpar interval/loop ZXing, `srcObject = null`.

Permissão negada, câmera ausente ou contexto inseguro: toast, campo manual visível, USB segue. Sem retry em loop.

## 9. Audio

Dois bips sintetizados, sem arquivo:

- Sucesso: tom curto agudo (~100–140 ms), mesmo em catálogo, Enter, câmera e + no modal
- Erro: tom grave curto, só código desconhecido

`AudioContext` retoma no primeiro toque/tecla do PDV. Se o navegador bloquear, a venda segue sem som.

## 10. Error handling

| Caso | Comportamento |
|------|----------------|
| Câmera negada / ausente / HTTP | Toast PT; manual + USB |
| Código desconhecido | Bip erro + toast; câmera segue |
| Complementos cancelados | Nada entra |
| Cache disco falhou | Segue pela rede |
| Imagem falhou | Placeholder |
| Faixa falhou | Sem números |
| Caixa fechado | Faixa sem totais; alerta atual permanece |
| Áudio bloqueado | Silêncio; fluxo segue |

Textos de UI novos em `pt` / `en` / `es`. Toasts de fallback em português, padrão do PDV.

## 11. Testing

### 11.1 Unitário (Vitest)

- `pos-barcode-lookup`: EAN, SKU, trim, produto inativo ignorado, código vazio
- debounce: mesmo código contínuo não soma; após 1500 ms ou ausência soma
- totais da sessão: só `completed` da sessão; inclui `pos`/`online`/`table`; ignora `cancelled`
- cache: hidrata snapshot; revalidação substitui lista; snapshot ausente não quebra

### 11.2 Manual

Nas duas rotas:

1. **Escanear** abre o modal; leitura soma carrinho + lista; bip
2. Código inexistente: bip de erro; câmera segue
3. iPhone Safari e Chrome Android leem EAN
4. USB no campo atual continua
5. Catálogo reabre com fotos sem piscar; tile afunda; bip
6. Faixa começa oculta; olho mostra; reload mantém a escolha
7. Caixa fechado não mostra totais
8. **Limpar tudo** pede confirmação e zera o carrinho

### 11.3 Gate

Arquivos `.ts`/`.tsx` alterados: `eslint --fix`, `eslint --max-warnings=0`, `tsc --noEmit`.  
`yarn check:amplify` depois de incluir `@zxing/browser`.

## 12. Acceptance criteria

1. Operador em `/dashboard/pos` e `/pos/terminal` abre a câmera, lê um EAN cadastrado e o produto entra no carrinho com bip.
2. O modal lista os itens do carrinho e permite +/−; **Pronto** só fecha.
3. Código inexistente não adiciona item.
4. Catálogo reaberto na mesma sessão do aparelho mostra produtos e imagens sem recarregar do zero.
5. Toque no tile do catálogo afunda e volta.
6. Qualquer adição de produto no PDV emite o bip de sucesso, inclusive catálogo e Enter.
7. Faixa mostra quantidade e total da sessão só depois do olho; a escolha persiste no aparelho.
8. Faixa nunca mostra valor de gaveta.
9. Fechamento cego em Financeiro → Caixa permanece igual.

## 13. Files (expected)

- Create: `src/sections/pos/pos-barcode-lookup.ts` + `pos-barcode-lookup.test.ts`
- Create: `src/sections/pos/pos-scan-audio.ts`
- Create: `src/sections/pos/pos-catalog-cache.ts` + `pos-catalog-cache.test.ts`
- Create: `src/sections/pos/pos-barcode-scan-dialog.tsx`
- Create: `src/sections/pos/pos-session-sales-strip.tsx` + teste dos totais
- Modify: `src/sections/pos/view/pos-checkout-view.tsx`
- Modify: `src/sections/pos/product-list-dialog.tsx`
- Modify: `src/locales/langs/pt/common.json`, `en/common.json`, `es/common.json`
- Modify: `package.json` / `yarn.lock` (`@zxing/browser`)
