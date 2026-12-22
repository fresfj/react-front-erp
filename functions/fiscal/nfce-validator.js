/**
 * Pre-flight SEFAZ NFC-e 4.00 & Focus NFe v2 Validator + Simulator.
 *
 * Validates every critical SEFAZ rule BEFORE calling Focus NFe or SEFAZ SOAP
 * so payload/XML bugs fail fast with clear Portuguese diagnostics instead of
 * consuming emission attempts or failing in production.
 */

const VALID_NFCE_CSOSN = new Set(['102', '103', '300', '400', '500', '900']);
const VALID_NFCE_CST = new Set(['00', '20', '40', '41', '60', '90']);
const ST_CODES = new Set(['500', '60', '10', '30', '70', '201', '202', '203']);
const ST_CFOPS = new Set(['5405', '5656']);
const NORMAL_CFOPS = new Set(['5101', '5102', '5103', '5104', '5115', '5933']);
const CARD_PAYMENT_CODES = new Set(['03', '04']);
const ELECTRONIC_PAYMENT_CODES = new Set(['03', '04', '17']);

function toCents(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

function digitsOnly(val) {
  return String(val || '').replace(/\D/g, '');
}

/**
 * Validates Focus NFe v2 NFC-e JSON payload against SEFAZ 4.00 rejection rules.
 * @param {object} payload
 * @param {{ nowMs?: number, maxDriftMs?: number }} [options]
 * @returns {{ ok: boolean, errors: string[] }}
 */
function validateFocusNfcePayload(payload, options = {}) {
  const errors = [];
  const nowMs = options.nowMs ?? Date.now();
  const maxDriftMs = options.maxDriftMs ?? 4.5 * 60 * 1000; // SEFAZ tolerance is 5 min

  if (!payload || typeof payload !== 'object') {
    return { ok: false, errors: ['Payload Focus NFC-e ausente ou inválido.'] };
  }

  // 1. Emitente + Responsável Técnico (Rejeição 972)
  if (digitsOnly(payload.cnpj_emitente).length !== 14) {
    errors.push('Emitente: cnpj_emitente deve conter 14 dígitos.');
  }
  if (!String(payload.nome_emitente || '').trim()) {
    errors.push('Emitente: nome_emitente é obrigatório.');
  }
  if (digitsOnly(payload.cnpj_responsavel_tecnico).length !== 14) {
    errors.push('Rejeição 972: cnpj_responsavel_tecnico (14 dígitos) é obrigatório.');
  }
  if (!String(payload.contato_responsavel_tecnico || '').trim()) {
    errors.push('Rejeição 972: contato_responsavel_tecnico é obrigatório.');
  }
  if (!String(payload.email_responsavel_tecnico || '').includes('@')) {
    errors.push('Rejeição 972: email_responsavel_tecnico válido é obrigatório.');
  }
  if (digitsOnly(payload.telefone_responsavel_tecnico).length < 10) {
    errors.push('Rejeição 972: telefone_responsavel_tecnico (10-11 dígitos) é obrigatório.');
  }

  // 2. Data-Hora de Emissão (Rejeição 703/704)
  const dtStr = String(payload.data_emissao || '');
  const maxPastMs = options.maxPastMs ?? 24 * 60 * 60 * 1000;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(dtStr)) {
    errors.push(`data_emissao inválida ("${dtStr}"): esperado YYYY-MM-DDTHH:mm:ss-03:00.`);
  } else {
    const parsedMs = Date.parse(dtStr);
    if (Number.isNaN(parsedMs)) {
      errors.push(`data_emissao não pôde ser interpretada ("${dtStr}").`);
    } else if (parsedMs - nowMs > maxDriftMs) {
      errors.push(
        `Rejeição 703: data_emissao (${dtStr}) está mais de 4.5 min no futuro em relação ao servidor.`
      );
    } else if (nowMs - parsedMs > maxPastMs) {
      errors.push(
        `Rejeição 704: data_emissao (${dtStr}) está muito atrasada em relação ao servidor.`
      );
    }
  }

  // 3. Destinatário (quando informado)
  if (payload.cpf_destinatario && digitsOnly(payload.cpf_destinatario).length !== 11) {
    errors.push('Destinatário: cpf_destinatario deve conter 11 dígitos.');
  }
  if (payload.cnpj_destinatario && digitsOnly(payload.cnpj_destinatario).length !== 14) {
    errors.push('Destinatário: cnpj_destinatario deve conter 14 dígitos.');
  }

  // 4. Itens (NCM, Origem, CSOSN/CST, CFOP, valores)
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) {
    errors.push('Itens: a NFC-e deve conter ao menos 1 item.');
  }

  let sumProdCents = 0;
  let sumDescCents = 0;
  let sumOutroCents = 0;

  items.forEach((item, idx) => {
    const nItem = idx + 1;
    const ncm = digitsOnly(item.codigo_ncm);
    if (ncm.length !== 8) {
      errors.push(`[nItem:${nItem}] Rejeição 778: codigo_ncm deve ter 8 dígitos ("${item.codigo_ncm}").`);
    }

    const cst = digitsOnly(item.icms_situacao_tributaria);
    if (options.crt === '1' || options.crt === '4') {
      if (!VALID_NFCE_CSOSN.has(cst)) {
        errors.push(
          `[nItem:${nItem}] Rejeição 590: Simples Nacional (CRT ${options.crt}) exige CSOSN válido (102/103/300/400/500/900), recebido "${item.icms_situacao_tributaria}".`
        );
      }
    } else if (options.crt === '3') {
      if (!VALID_NFCE_CST.has(cst)) {
        errors.push(
          `[nItem:${nItem}] Rejeição 590: Regime Normal (CRT 3) exige CST válido (00/20/40/41/60/90), recebido "${item.icms_situacao_tributaria}".`
        );
      }
    } else if (!VALID_NFCE_CSOSN.has(cst) && !VALID_NFCE_CST.has(cst)) {
      errors.push(
        `[nItem:${nItem}] Rejeição 383/769: icms_situacao_tributaria "${item.icms_situacao_tributaria}" não permitida na NFC-e.`
      );
    }

    const cfop = digitsOnly(item.cfop);
    if (ST_CODES.has(cst)) {
      if (!ST_CFOPS.has(cfop)) {
        errors.push(
          `[nItem:${nItem}] Rejeição 771: CFOP "${cfop}" incompatível com CSOSN/CST ST "${cst}" (esperado 5405).`
        );
      }
    } else if (!NORMAL_CFOPS.has(cfop)) {
      errors.push(
        `[nItem:${nItem}] Rejeição 771: CFOP "${cfop}" incompatível com CSOSN/CST "${cst}" (esperado 5102).`
      );
    }

    const qty = Number(item.quantidade_comercial);
    const unit = Number(item.valor_unitario_comercial);
    const grossCents = toCents(item.valor_bruto);
    const expectedGrossCents = Math.round(qty * unit * 100);
    if (!(qty > 0) || !(unit > 0) || grossCents <= 0) {
      errors.push(`[nItem:${nItem}] Quantidade, valor unitário e valor bruto devem ser maiores que zero.`);
    } else if (Math.abs(grossCents - expectedGrossCents) > 1) {
      errors.push(
        `[nItem:${nItem}] Rejeição 629: valor_bruto (${item.valor_bruto}) difere de qty*unit (${(expectedGrossCents / 100).toFixed(2)}).`
      );
    }

    sumProdCents += grossCents;
    sumDescCents += toCents(item.valor_desconto);
    sumOutroCents += toCents(item.valor_outras_despesas);
  });

  // 5. Totais (Rejeição 610)
  const headerProdCents = toCents(payload.valor_produtos);
  const headerDescCents = toCents(payload.valor_desconto);
  const headerOutroCents = toCents(payload.valor_outras_despesas);
  const headerTotalCents = toCents(payload.valor_total);

  if (headerProdCents !== sumProdCents) {
    errors.push(
      `Rejeição 610: valor_produtos (${payload.valor_produtos}) difere da soma dos itens (${(sumProdCents / 100).toFixed(2)}).`
    );
  }
  if (headerDescCents !== sumDescCents) {
    errors.push(
      `Rejeição 610: valor_desconto (${payload.valor_desconto}) difere da soma dos descontos dos itens (${(sumDescCents / 100).toFixed(2)}).`
    );
  }
  if (headerOutroCents !== sumOutroCents) {
    errors.push(
      `Rejeição 610: valor_outras_despesas (${payload.valor_outras_despesas}) difere da soma dos itens (${(sumOutroCents / 100).toFixed(2)}).`
    );
  }

  const expectedTotalCents = headerProdCents - headerDescCents + headerOutroCents;
  if (headerTotalCents !== expectedTotalCents || headerTotalCents <= 0) {
    errors.push(
      `Rejeição 610: valor_total (${payload.valor_total}) difere de vProd - vDesc + vOutro (${(expectedTotalCents / 100).toFixed(2)}).`
    );
  }

  // 6. Formas de pagamento & Troco (Rejeições 391, 441, 865, 866)
  const payments = Array.isArray(payload.formas_pagamento) ? payload.formas_pagamento : [];
  if (payments.length === 0) {
    errors.push('Pagamentos: formas_pagamento deve conter ao menos 1 forma de pagamento.');
  }

  let sumPagCents = 0;
  payments.forEach((p, idx) => {
    const code = String(p.forma_pagamento || '');
    const amtCents = toCents(p.valor_pagamento);
    if (amtCents <= 0) {
      errors.push(`Pagamento #${idx + 1}: valor_pagamento deve ser maior que zero.`);
    }
    sumPagCents += amtCents;

    if (ELECTRONIC_PAYMENT_CODES.has(code)) {
      if (String(p.tipo_integracao || '') !== '1' && String(p.tipo_integracao || '') !== '2') {
        errors.push(
          `Pagamento #${idx + 1} (forma ${code}): Rejeição 391 — tipo_integracao ("1" ou "2") obrigatório para cartão/PIX.`
        );
      }
    }
    if (CARD_PAYMENT_CODES.has(code)) {
      if (!String(p.bandeira_operadora || '').trim()) {
        errors.push(
          `Pagamento #${idx + 1} (forma ${code}): Rejeição 391 — bandeira_operadora obrigatória para cartão crédito/débito.`
        );
      }
    }
    if (code === '99' && !String(p.descricao_pagamento || '').trim()) {
      errors.push(
        `Pagamento #${idx + 1} (forma 99): Rejeição 441 — descricao_pagamento obrigatória para forma "Outros".`
      );
    }
  });

  if (sumPagCents < headerTotalCents) {
    errors.push(
      `Rejeição 865: soma dos pagamentos (${(sumPagCents / 100).toFixed(2)}) menor que valor_total (${(headerTotalCents / 100).toFixed(2)}).`
    );
  }

  const expectedTrocoCents = Math.max(0, sumPagCents - headerTotalCents);
  const trocoCents = toCents(payload.valor_troco);
  if (expectedTrocoCents !== trocoCents) {
    errors.push(
      `Rejeição 866: valor_troco (${(trocoCents / 100).toFixed(2)}) deve ser ${(expectedTrocoCents / 100).toFixed(2)}.`
    );
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Validates SEFAZ-direct NFC-e 4.00 XML against critical structural & business rules.
 * @param {string} xml
 * @param {{ nowMs?: number, maxDriftMs?: number }} [options]
 * @returns {{ ok: boolean, errors: string[] }}
 */
function validateNfceXml(xml, options = {}) {
  const errors = [];
  const nowMs = options.nowMs ?? Date.now();
  const maxDriftMs = options.maxDriftMs ?? 4.5 * 60 * 1000;

  if (!xml || typeof xml !== 'string') {
    return { ok: false, errors: ['XML NFC-e ausente.'] };
  }

  const dhMatch = xml.match(/<dhEmi>([^<]+)<\/dhEmi>/);
  const maxPastMs = options.maxPastMs ?? 24 * 60 * 60 * 1000;
  if (!dhMatch) {
    errors.push('XML: tag <dhEmi> ausente.');
  } else {
    const dtStr = dhMatch[1];
    const parsedMs = Date.parse(dtStr);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(dtStr) || Number.isNaN(parsedMs)) {
      errors.push(`XML: <dhEmi> inválida ("${dtStr}").`);
    } else if (parsedMs - nowMs > maxDriftMs) {
      errors.push(`XML Rejeição 703: <dhEmi> (${dtStr}) está no futuro em relação ao servidor.`);
    } else if (nowMs - parsedMs > maxPastMs) {
      errors.push(`XML Rejeição 704: <dhEmi> (${dtStr}) está muito atrasada em relação ao servidor.`);
    }
  }

  const crt = (xml.match(/<CRT>([^<]+)<\/CRT>/) || [])[1] || '';

  const detPagMatches = [...xml.matchAll(/<detPag>([\s\S]*?)<\/detPag>/g)];
  if (detPagMatches.length === 0) {
    errors.push('XML: nenhum grupo <detPag> encontrado.');
  }

  let xmlSumPagCents = 0;
  detPagMatches.forEach((m, idx) => {
    const block = m[1];
    const tPag = (block.match(/<tPag>([^<]+)<\/tPag>/) || [])[1] || '';
    const vPag = (block.match(/<vPag>([^<]+)<\/vPag>/) || [])[1] || '0';
    xmlSumPagCents += toCents(vPag);
    if (ELECTRONIC_PAYMENT_CODES.has(tPag) && !/<card>[\s\S]*<tpIntegra>[12]<\/tpIntegra>[\s\S]*<\/card>/.test(block)) {
      errors.push(`XML Pagamento #${idx + 1} (tPag=${tPag}): Rejeição 391 — bloco <card><tpIntegra> ausente.`);
    }
    if (tPag === '99' && !/<xPag>[^<]+<\/xPag>/.test(block)) {
      errors.push(`XML Pagamento #${idx + 1} (tPag=99): Rejeição 441 — tag <xPag> ausente.`);
    }
  });

  const detMatches = [...xml.matchAll(/<det nItem="(\d+)">([\s\S]*?)<\/det>/g)];
  if (detMatches.length === 0) {
    errors.push('XML: nenhum item <det> encontrado.');
  }

  let xmlSumProdCents = 0;
  let xmlSumDescCents = 0;
  let xmlSumOutroCents = 0;
  detMatches.forEach((m) => {
    const nItem = m[1];
    const block = m[2];
    const ncm = digitsOnly((block.match(/<NCM>([^<]+)<\/NCM>/) || [])[1]);
    if (ncm.length !== 8) {
      errors.push(`XML [nItem:${nItem}] Rejeição 778: NCM "${ncm}" deve conter 8 dígitos.`);
    }
    const cfop = (block.match(/<CFOP>([^<]+)<\/CFOP>/) || [])[1] || '';
    const csosn = (block.match(/<CSOSN>([^<]+)<\/CSOSN>/) || [])[1] || '';
    const cst = (block.match(/<CST>([^<]+)<\/CST>/) || [])[1] || '';
    const taxCode = csosn || cst;

    if ((crt === '1' || crt === '4') && !VALID_NFCE_CSOSN.has(csosn)) {
      errors.push(`XML [nItem:${nItem}] Rejeição 590: CRT ${crt} exige CSOSN válido, recebido "${taxCode}".`);
    } else if (crt === '3' && !VALID_NFCE_CST.has(cst)) {
      errors.push(`XML [nItem:${nItem}] Rejeição 590: CRT 3 exige CST válido, recebido "${taxCode}".`);
    }

    if (ST_CODES.has(taxCode) && !ST_CFOPS.has(cfop)) {
      errors.push(`XML [nItem:${nItem}] Rejeição 771/725: CFOP ${cfop} incompatível com CSOSN/CST ${taxCode}.`);
    } else if (!ST_CODES.has(taxCode) && !NORMAL_CFOPS.has(cfop)) {
      errors.push(`XML [nItem:${nItem}] Rejeição 771/725: CFOP ${cfop} incompatível com CSOSN/CST ${taxCode}.`);
    }

    const qCom = Number((block.match(/<qCom>([^<]+)<\/qCom>/) || [])[1] || 0);
    const vUnCom = Number((block.match(/<vUnCom>([^<]+)<\/vUnCom>/) || [])[1] || 0);
    const vProdCents = toCents((block.match(/<vProd>([^<]+)<\/vProd>/) || [])[1]);
    const expectedVProd = Math.round(qCom * vUnCom * 100);
    if (!(qCom > 0) || !(vUnCom > 0) || vProdCents <= 0) {
      errors.push(`XML [nItem:${nItem}] Quantidade, valor unitário e vProd devem ser maiores que zero.`);
    } else if (Math.abs(vProdCents - expectedVProd) > 1) {
      errors.push(`XML [nItem:${nItem}] Rejeição 629: vProd (${(vProdCents / 100).toFixed(2)}) difere de qCom*vUnCom (${(expectedVProd / 100).toFixed(2)}).`);
    }

    xmlSumProdCents += vProdCents;
    xmlSumDescCents += toCents((block.match(/<vDesc>([^<]+)<\/vDesc>/) || [])[1]);
    xmlSumOutroCents += toCents((block.match(/<vOutro>([^<]+)<\/vOutro>/) || [])[1]);
  });

  const totBlock = (xml.match(/<ICMSTot>([\s\S]*?)<\/ICMSTot>/) || [])[1] || '';
  if (totBlock) {
    const totProd = toCents((totBlock.match(/<vProd>([^<]+)<\/vProd>/) || [])[1]);
    const totDesc = toCents((totBlock.match(/<vDesc>([^<]+)<\/vDesc>/) || [])[1]);
    const totOutro = toCents((totBlock.match(/<vOutro>([^<]+)<\/vOutro>/) || [])[1]);
    const totNF = toCents((totBlock.match(/<vNF>([^<]+)<\/vNF>/) || [])[1]);

    if (totProd !== xmlSumProdCents) {
      errors.push(`XML Rejeição 610: ICMSTot/vProd difere da soma dos itens.`);
    }
    if (totDesc !== xmlSumDescCents) {
      errors.push(`XML Rejeição 610: ICMSTot/vDesc difere da soma dos descontos.`);
    }
    if (totOutro !== xmlSumOutroCents) {
      errors.push(`XML Rejeição 610: ICMSTot/vOutro difere da soma de vOutro.`);
    }
    if (totNF !== totProd - totDesc + totOutro || totNF <= 0) {
      errors.push(`XML Rejeição 610: ICMSTot/vNF difere de vProd - vDesc + vOutro.`);
    }
    if (xmlSumPagCents < totNF) {
      errors.push(`XML Rejeição 865: soma de <vPag> menor que <vNF>.`);
    }
    const xmlTrocoCents = toCents((xml.match(/<vTroco>([^<]+)<\/vTroco>/) || [])[1]);
    const expectedTroco = Math.max(0, xmlSumPagCents - totNF);
    if (xmlTrocoCents !== expectedTroco) {
      errors.push(`XML Rejeição 866: <vTroco> (${(xmlTrocoCents / 100).toFixed(2)}) deveria ser ${(expectedTroco / 100).toFixed(2)}.`);
    }
  }

  if (!/<infRespTec>[\s\S]*<CNPJ>\d{14}<\/CNPJ>[\s\S]*<xContato>[^<]+<\/xContato>[\s\S]*<email>[^<]+<\/email>[\s\S]*<fone>\d{10,11}<\/fone>[\s\S]*<\/infRespTec>/.test(xml)) {
    errors.push('XML Rejeição 972: grupo <infRespTec> ausente ou incompleto.');
  }

  return { ok: errors.length === 0, errors };
}

module.exports = {
  validateFocusNfcePayload,
  validateNfceXml,
};
