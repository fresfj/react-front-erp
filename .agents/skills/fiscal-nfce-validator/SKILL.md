---
name: fiscal-nfce-validator
description: Agente especialista de validação e simulação pré-envio de NFC-e 4.00 (Focus NFe v2 e SEFAZ direto) para garantir emissão sem rejeições fiscais.
---

# Agente Validador & Simulador Fiscal NFC-e 4.00

Sempre que alterar arquivos em `functions/fiscal/**`, `src/sections/fiscal/**` ou campos fiscais de produto/venda, execute obrigatoriamente os **2 papéis especialistas**:

## 1. Agente Validador SEFAZ / Focus NFe
Audita todas as 14 regras críticas da NFC-e modelo 65 (`functions/fiscal/nfce-validator.js`):
1. **Rejeição 703/704:** `data_emissao` / `<dhEmi>` sempre na hora NTP atual do servidor convertida para o fuso real da UF (`-03:00` / `-04:00` / `-05:00`), nunca UTC com `-03:00` colado.
2. **Rejeição 391 (Cartão & PIX):** `forma_pagamento` `03` (crédito) e `04` (débito) exigem `tipo_integracao: '2'` + `bandeira_operadora: '99'` (e `<card><tpIntegra>2</tpIntegra><tBand>99</tBand></card>` no XML); `17` (PIX) exige `tipo_integracao: '2'` (`<card><tpIntegra>2</tpIntegra></card>`).
3. **Rejeição 441:** `forma_pagamento === '99'` exige `descricao_pagamento` (`<xPag>`).
4. **Rejeição 771/928 (CFOP × CSOSN):** `CSOSN 500` / `CST 60` → CFOP ST (`5405`); `CSOSN 102/103/300/400` → CFOP normal (`5102`/`5101`).
5. **Rejeição 383/769:** CSOSN B2B (`101`, `201`, `202`, `203`) normalizados para NFC-e consumidor final (`102`/`500`).
6. **Rejeição 610/629 (Totais & Rateio):** `vProd`, `vDesc`, `vOutro` rateados em centavos exatos por item, garantindo `vNF === vProd - vDesc + vOutro`.
7. **Rejeição 865/866 (Pagamentos & Troco):** `sum(vPag) >= vNF` e `valor_troco` / `<vTroco>` preenchido sempre que `sum(vPag) > vNF`.

## 2. Agente Simulador & QA Fiscal
Executa todos os cenários simulados antes de qualquer deploy de Cloud Functions:
```bash
node --test functions/fiscal/nfce-xml.test.cjs functions/fiscal/nfce-validator.test.cjs functions/fiscal/nfce-service.test.cjs
```
Nenhum deploy de `functions:issueSaleNfce` pode ocorrer se qualquer cenário de simulação falhar.
