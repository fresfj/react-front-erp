const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { buildNfceXml, resolveCrt } = require('./nfce-xml');
const { buildFocusNfcePayload, normalizeAuthorized } = require('./fiscal-issuer');
const { validateFocusNfcePayload, validateNfceXml } = require('./nfce-validator');
const { issueSaleNfceForEnterprise } = require('./nfce-service');
const { parseAutorizacaoResponse } = require('./sefaz-client');

const BASE_ENTERPRISE = {
  name: 'SUPER ACAI LTDA',
  document: '12345678000195',
  state: 'PA',
  taxRegime: 'simples',
  nfceSeries: '1',
  city: 'Belem',
  address: 'Av Nazare',
  addressNumber: '100',
  neighborhood: 'Centro',
  zipCode: '66035170',
};

const BASE_PRODUCTS = [
  { id: 'p-acai', sku: 'ACAI500', name: 'Acai 500ml', ncm: '21069090', origin: 0, cstOrCsosn: '102', cfopSaleDefault: '5102', unit: 'UN' },
  { id: 'p-refri', sku: 'REFRI350', name: 'Refrigerante Lata', ncm: '22021000', origin: 0, cstOrCsosn: '500', cfopSaleDefault: '5102', unit: 'UN' },
  { id: 'p-agua', sku: 'AGUA500', name: 'Agua Mineral', ncm: '22011000', origin: 0, cstOrCsosn: '500', cfopSaleDefault: '5405', unit: 'UN' },
  { id: 'p-b2b', sku: 'B2B01', name: 'Item CSOSN 101 Legado', ncm: '21069090', origin: 0, cstOrCsosn: '101', cfopSaleDefault: '5405', unit: 'UN' },
];

const PRODUCTS_BY_ID = Object.fromEntries(BASE_PRODUCTS.map((p) => [p.id, p]));

function simulateFullPipeline(sale, enterprise = BASE_ENTERPRISE) {
  const focusPayload = buildFocusNfcePayload({
    sale,
    enterprise,
    productsById: PRODUCTS_BY_ID,
    secrets: { cscId: '1', cscToken: 'TEST-CSC' },
  });
  const focusCheck = validateFocusNfcePayload(focusPayload, {
    crt: resolveCrt(enterprise.taxRegime),
  });
  assert.equal(focusCheck.ok, true, `Focus validation failed: ${focusCheck.errors.join(' | ')}`);

  const { xml } = buildNfceXml({
    sale,
    enterprise,
    products: BASE_PRODUCTS,
    environment: 'homologation',
    csc: { cscId: '1', cscToken: 'TEST-CSC' },
  });
  const xmlCheck = validateNfceXml(xml);
  assert.equal(xmlCheck.ok, true, `XML validation failed: ${xmlCheck.errors.join(' | ')}`);

  return { focusPayload, xml };
}

describe('NFC-e 4.00 Full Validation & Simulation Suite', () => {
  it('1. Venda PDV com Cartão de Crédito + item ST (CSOSN 500 com CFOP 5102 corrigido para 5405)', () => {
    const { focusPayload, xml } = simulateFullPipeline({
      id: 'sale-credit',
      subtotal: 37,
      total: 37,
      items: [
        { productId: 'p-acai', productName: 'Acai 500ml', qty: 1, unitPrice: 30 },
        { productId: 'p-refri', productName: 'Refrigerante Lata', qty: 1, unitPrice: 7 },
      ],
      payments: [{ method: 'credit', amount: 37 }],
    });

    assert.equal(focusPayload.items[0].cfop, '5102');
    assert.equal(focusPayload.items[1].cfop, '5405');
    assert.equal(focusPayload.formas_pagamento[0].forma_pagamento, '03');
    assert.equal(focusPayload.formas_pagamento[0].tipo_integracao, '2');
    assert.equal(focusPayload.formas_pagamento[0].bandeira_operadora, '99');
    assert.match(xml, /<card><tpIntegra>2<\/tpIntegra><tBand>99<\/tBand><\/card>/);
  });

  it('2. Venda PDV com Cartão de Débito + item CSOSN 101 legado (normalizado para 102 + CFOP 5102)', () => {
    const { focusPayload } = simulateFullPipeline({
      id: 'sale-debit',
      subtotal: 20,
      total: 20,
      items: [{ productId: 'p-b2b', productName: 'Item Legado', qty: 2, unitPrice: 10 }],
      payments: [{ method: 'debit', amount: 20 }],
    });

    assert.equal(focusPayload.items[0].icms_situacao_tributaria, '102');
    assert.equal(focusPayload.items[0].cfop, '5102');
    assert.equal(focusPayload.formas_pagamento[0].forma_pagamento, '04');
    assert.equal(focusPayload.formas_pagamento[0].tipo_integracao, '2');
    assert.equal(focusPayload.formas_pagamento[0].bandeira_operadora, '99');
  });

  it('3. Venda PDV com PIX + desconto global (discountAmount) rateado por item em centavos exatos', () => {
    const { focusPayload } = simulateFullPipeline({
      id: 'sale-pix-disc',
      subtotal: 42,
      discountAmount: 5,
      total: 37,
      items: [
        { productId: 'p-acai', productName: 'Acai 500ml', qty: 1, unitPrice: 30 },
        { productId: 'p-refri', productName: 'Refrigerante Lata', qty: 1, unitPrice: 7 },
        { productId: 'p-agua', productName: 'Agua Mineral', qty: 1, unitPrice: 5 },
      ],
      payments: [{ method: 'pix', amount: 37 }],
    });

    assert.equal(focusPayload.valor_produtos, '42.00');
    assert.equal(focusPayload.valor_desconto, '5.00');
    assert.equal(focusPayload.valor_total, '37.00');
    assert.equal(focusPayload.formas_pagamento[0].forma_pagamento, '17');
    assert.equal(focusPayload.formas_pagamento[0].tipo_integracao, '2');
    assert.equal(focusPayload.formas_pagamento[0].bandeira_operadora, undefined);
  });

  it('4. Venda PDV em Dinheiro com Troco (valor_troco e <vTroco>)', () => {
    const { focusPayload, xml } = simulateFullPipeline({
      id: 'sale-cash-troco',
      subtotal: 37,
      total: 37,
      items: [
        { productId: 'p-acai', productName: 'Acai 500ml', qty: 1, unitPrice: 30 },
        { productId: 'p-refri', productName: 'Refrigerante Lata', qty: 1, unitPrice: 7 },
      ],
      payments: [{ method: 'cash', amount: 50 }],
    });

    assert.equal(focusPayload.valor_troco, '13.00');
    assert.match(xml, /<vTroco>13\.00<\/vTroco>/);
  });

  it('5. Venda Mista (PIX + Crédito + Dinheiro + Crediário 05 + Vale-Troca 99 com descricao_pagamento)', () => {
    const { focusPayload, xml } = simulateFullPipeline({
      id: 'sale-mixed',
      subtotal: 60,
      total: 60,
      items: [{ productId: 'p-acai', productName: 'Acai 500ml', qty: 2, unitPrice: 30 }],
      payments: [
        { method: 'pix', amount: 20 },
        { method: 'credit', amount: 15 },
        { method: 'cash', amount: 10 },
        { method: 'credit_tab', amount: 10 },
        { method: 'store_credit', amount: 5 },
      ],
    });

    const lojaPay = focusPayload.formas_pagamento.find((p) => p.forma_pagamento === '05');
    assert.equal(lojaPay?.valor_pagamento, '10.00');
    const otherPay = focusPayload.formas_pagamento.find((p) => p.forma_pagamento === '99');
    assert.equal(otherPay?.descricao_pagamento, 'Outros');
    assert.match(xml, /<tPag>99<\/tPag><xPag>Outros<\/xPag>/);
  });

  it('6. Venda Online (credit_card) com taxa de entrega (deliveryFee) e CPF na nota', () => {
    const { focusPayload } = simulateFullPipeline({
      id: 'sale-online',
      subtotal: 30,
      deliveryFee: 6.5,
      total: 36.5,
      customerDocument: '123.456.789-01',
      items: [{ productId: 'p-acai', productName: 'Acai 500ml', qty: 1, unitPrice: 30 }],
      payments: [{ method: 'credit_card', amount: 36.5 }],
    });

    assert.equal(focusPayload.valor_outras_despesas, '6.50');
    assert.equal(focusPayload.valor_total, '36.50');
    assert.equal(focusPayload.cpf_destinatario, '12345678901');
    assert.equal(focusPayload.formas_pagamento[0].forma_pagamento, '03');
    assert.equal(focusPayload.formas_pagamento[0].tipo_integracao, '2');
  });

  it('7. Reemissão de venda antiga (3 dias atrás) gera data_emissao atual no fuso correto da UF', () => {
    const oldDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const { focusPayload } = simulateFullPipeline(
      {
        id: 'sale-old-reissue',
        createdAt: oldDate,
        subtotal: 30,
        total: 30,
        items: [{ productId: 'p-acai', productName: 'Acai 500ml', qty: 1, unitPrice: 30 }],
        payments: [{ method: 'pix', amount: 30 }],
      },
      { ...BASE_ENTERPRISE, state: 'AM' }
    );

    assert.match(focusPayload.data_emissao, /-04:00$/);
  });

  it('8. Validador bloqueia intencionalmente payloads inválidos (Rejeições 391, 610, 703, 771, 866)', () => {
    const bad = validateFocusNfcePayload({
      cnpj_emitente: '12345678000195',
      nome_emitente: 'TESTE',
      data_emissao: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, '-03:00'),
      items: [
        {
          codigo_ncm: '21069090',
          icms_situacao_tributaria: '500',
          cfop: '5102',
          quantidade_comercial: '1',
          valor_unitario_comercial: '10.00',
          valor_bruto: '10.00',
        },
      ],
      formas_pagamento: [{ forma_pagamento: '03', valor_pagamento: '20.00' }],
      valor_produtos: '10.00',
      valor_desconto: '0.00',
      valor_total: '10.00',
    });

    assert.equal(bad.ok, false);
    assert.ok(bad.errors.some((e) => e.includes('703')));
    assert.ok(bad.errors.some((e) => e.includes('771')));
    assert.ok(bad.errors.some((e) => e.includes('391')));
    assert.ok(bad.errors.some((e) => e.includes('866')));
  });

  it('9. Desconto por item (lineDiscount) + desconto global (discountAmount) somados sem pagamento fantasma', () => {
    const { focusPayload } = simulateFullPipeline({
      id: 'sale-both-discounts',
      subtotal: 34,
      discountAmount: 2,
      total: 32,
      items: [
        { productId: 'p-acai', productName: 'Acai 500ml', qty: 1, unitPrice: 30, lineDiscount: 3 },
        { productId: 'p-refri', productName: 'Refrigerante Lata', qty: 1, unitPrice: 7, lineDiscount: 0 },
      ],
      payments: [{ method: 'pix', amount: 32 }],
    });

    assert.equal(focusPayload.valor_produtos, '37.00');
    assert.equal(focusPayload.valor_desconto, '5.00');
    assert.equal(focusPayload.valor_total, '32.00');
    assert.equal(focusPayload.formas_pagamento.length, 1);
    assert.equal(focusPayload.formas_pagamento[0].valor_pagamento, '32.00');
  });

  it('10. Quantidade fracionada (0.350 kg) e preço unitário com 3 casas (1.999) sem Rejeição 629', () => {
    const { focusPayload } = simulateFullPipeline({
      id: 'sale-fractional',
      subtotal: 37.46,
      total: 37.46,
      items: [
        { productId: 'p-acai', productName: 'Acai kg', qty: 0.35, unitPrice: 49.9 },
        { productId: 'p-agua', productName: 'Item 3 casas', qty: 10, unitPrice: 1.999 },
      ],
      payments: [{ method: 'debit_card', amount: 37.46 }],
    });

    assert.equal(focusPayload.items[1].valor_unitario_comercial, '1.999');
    assert.equal(focusPayload.items[1].valor_bruto, '19.99');
    assert.equal(focusPayload.valor_total, '37.46');
  });

  it('11. Simples Nacional (CRT 1) normaliza CST legado (00/60) e CFOP 5401 para CSOSN 102/500 e CFOP 5102/5405', () => {
    const legacyProducts = [
      { id: 'p-cst00', sku: 'L00', name: 'Legado 00', ncm: '21069090', origin: 0, cstOrCsosn: '00', cfopSaleDefault: '5102', unit: 'UN' },
      { id: 'p-cst60', sku: 'L60', name: 'Legado 60', ncm: '22021000', origin: 0, cstOrCsosn: '60', cfopSaleDefault: '5401', unit: 'UN' },
    ];
    const sale = {
      id: 'sale-legacy-cst',
      total: 25,
      items: [
        { productId: 'p-cst00', productName: 'Legado 00', qty: 1, unitPrice: 15 },
        { productId: 'p-cst60', productName: 'Legado 60', qty: 1, unitPrice: 10 },
      ],
      payments: [{ method: 'pix', amount: 25 }],
    };
    const payload = buildFocusNfcePayload({
      sale,
      enterprise: BASE_ENTERPRISE,
      productsById: Object.fromEntries(legacyProducts.map((p) => [p.id, p])),
      secrets: { cscId: '1', cscToken: 'TEST-CSC' },
    });
    const check = validateFocusNfcePayload(payload, { crt: '1' });
    assert.equal(check.ok, true, check.errors.join(' | '));
    assert.equal(payload.items[0].icms_situacao_tributaria, '102');
    assert.equal(payload.items[0].cfop, '5102');
    assert.equal(payload.items[1].icms_situacao_tributaria, '500');
    assert.equal(payload.items[1].cfop, '5405');

    const { xml } = buildNfceXml({
      sale,
      enterprise: BASE_ENTERPRISE,
      products: legacyProducts,
      environment: 'homologation',
      csc: { cscId: '1', cscToken: 'TEST-CSC' },
    });
    const xmlCheck = validateNfceXml(xml);
    assert.equal(xmlCheck.ok, true, xmlCheck.errors.join(' | '));
  });

  it('12. normalizeAuthorized preserva mensagem_sefaz + status_sefaz e normaliza chave NFe + caminho_danfe relativo', () => {
    assert.throws(
      () =>
        normalizeAuthorized(
          {
            status: 'erro_autorizacao',
            status_sefaz: '391',
            mensagem_sefaz: 'Rejeicao: Nao informados os dados do cartao',
          },
          'sale-err'
        ),
      /\[SEFAZ 391\] Rejeicao: Nao informados os dados do cartao/
    );

    const ok = normalizeAuthorized(
      {
        status: 'autorizado',
        numero: '42',
        chave_nfe: 'NFe41261212345678000195650010000000421000000429',
        protocolo_autorizacao: '141260000000042',
        caminho_danfe: '/arquivos_development/danfe/42.html',
      },
      'sale-ok',
      'homologation'
    );
    assert.equal(ok.nfceKey, '41261212345678000195650010000000421000000429');
    assert.equal(ok.nfceProtocol, '141260000000042');
    assert.equal(ok.nfceDanfeUrl, 'https://homologacao.focusnfe.com.br/arquivos_development/danfe/42.html');
  });

  it('13. Idempotência: venda já autorizada não reemite e venda cancelada é bloqueada', async () => {
    const store = new Map([
      ['enterprises/e1', { ...BASE_ENTERPRISE, nfceEnabled: true, fiscalIssuerProvider: 'mock' }],
      [
        'enterprises/e1/sales/s-auth',
        {
          status: 'completed',
          nfceStatus: 'authorized',
          nfceNumber: '123',
          nfceKey: '412612123456780001956500100000012310000001239',
          nfceProtocol: '141260000000123',
          items: [{ productId: 'p-acai', qty: 1, unitPrice: 30 }],
        },
      ],
      [
        'enterprises/e1/sales/s-cancel',
        {
          status: 'cancelled',
          nfceStatus: 'none',
          items: [{ productId: 'p-acai', qty: 1, unitPrice: 30 }],
        },
      ],
    ]);
    const fakeDb = {
      doc: (path) => ({
        async get() {
          return { exists: store.has(path), data: () => store.get(path) };
        },
        async set(data) {
          store.set(path, { ...(store.get(path) || {}), ...data });
        },
      }),
    };

    let issuerCalls = 0;
    const issuerFactory = () => ({
      async issue() {
        issuerCalls += 1;
        return { status: 'authorized', nfceNumber: '999', nfceKey: 'X', nfceProtocol: 'P' };
      },
    });

    const already = await issueSaleNfceForEnterprise(fakeDb, {
      enterpriseId: 'e1',
      saleId: 's-auth',
      issuerFactory,
    });
    assert.equal(already.alreadyAuthorized, true);
    assert.equal(already.nfceNumber, '123');
    assert.equal(issuerCalls, 0);

    await assert.rejects(
      () =>
        issueSaleNfceForEnterprise(fakeDb, {
          enterpriseId: 'e1',
          saleId: 's-cancel',
          issuerFactory,
        }),
      /Venda cancelada/
    );
    assert.equal(issuerCalls, 0);
  });

  it('14. SEFAZ-direct parseAutorizacaoResponse lê <infProt> (100 Autorizado) ignorando cStat 104 do lote', () => {
    const syncAuthXml = `<retEnviNFe versao="4.00"><cStat>104</cStat><xMotivo>Lote processado</xMotivo><protNFe versao="4.00"><infProt><chNFe>41261253007816000103650010000000011000000019</chNFe><nProt>141260000000001</nProt><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe></retEnviNFe>`;
    const parsed = parseAutorizacaoResponse(syncAuthXml);
    assert.equal(parsed.status, 'authorized');
    assert.equal(parsed.cStat, '100');
    assert.equal(parsed.nfceProtocol, '141260000000001');
    assert.equal(parsed.nfceKey, '41261253007816000103650010000000011000000019');
  });
});
