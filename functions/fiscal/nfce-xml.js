/**
 * NFC-e (modelo 65) XML 4.00 builder for SEFAZ-direct and SEFAZ-simulator.
 *
 * Follows NF-e 4.00 XSD element order:
 *   <NFe xmlns="http://www.portalfiscal.inf.br/nfe">
 *     <infNFe Id="NFe{44}" versao="4.00">...</infNFe>
 *     <infNFeSupl><qrCode>...</qrCode><urlChave>...</urlChave></infNFeSupl>
 *     <!-- Signature is appended after </infNFeSupl> by a1-signer.js -->
 *   </NFe>
 */

const crypto = require('node:crypto');
const { UF_IBGE, UF_CAPITAL_IBGE, resolveNfceEndpoint } = require('./uf-endpoints');

const HOMOLOGATION_ITEM_DESC =
  'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';

function digitsOnly(value) {
  return String(value || '').replace(/\D/g, '');
}

function moneyStr(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(2);
}

/**
 * Formats unit price preserving fractional decimals (up to 4 places when needed)
 * so qty * unitPrice matches vProd without triggering SEFAZ Rejeição 629.
 */
function unitPriceStr(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  const rounded2 = Math.round(n * 100) / 100;
  if (Math.abs(n - rounded2) < 1e-6) return n.toFixed(2);
  return n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.00');
}

function qtyStr(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '1.0000';
  return n.toFixed(4);
}

function escapeXml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function paymentCode(method) {
  const m = String(method || '').trim().toLowerCase();
  if (m === 'cash' || m === 'dinheiro') return '01';
  if (m === 'debit' || m === 'debit_card' || m === 'debito') return '04';
  if (m === 'credit' || m === 'credit_card' || m === 'credito') return '03';
  if (m === 'credit_tab' || m === 'crediario' || m === 'fiado') return '05';
  if (m === 'pix') return '17';
  if (m === 'voucher' || m === 'vale_alimentacao') return '10';
  if (m === 'meal_voucher' || m === 'vale_refeicao') return '11';
  return '99';
}

function resolveSafeNfceCsosn(cstOrCsosn, crt) {
  const code = digitsOnly(cstOrCsosn);
  if (crt === '3') {
    if (code === '500' || code === '201' || code === '202' || code === '203') return '60';
    if (code === '400' || code === '300' || code === '103') return '40';
    const cst = code.padStart(2, '0').slice(0, 2);
    if (['00', '20', '40', '41', '60', '90'].includes(cst)) return cst;
    return '00';
  }
  // Simples Nacional / MEI (CRT 1 ou 4): exige CSOSN 3 dígitos (Rejeição 590)
  // Converte CST 2 dígitos legado para CSOSN equivalente
  if (code === '60' || code === '10' || code === '30' || code === '70') return '500';
  if (code === '40' || code === '41') return '400';
  if (code === '00' || code === '20' || code === '90') return '102';
  // NFC-e (mod 65, consumidor final Simples Nacional) não aceita 101/201/202/203
  if (code === '101') return '102';
  if (code === '201' || code === '202' || code === '203') return '500';
  if (['102', '103', '300', '400', '500', '900'].includes(code)) return code;
  return '102';
}

function prorateCents(totalCents, weightsCents) {
  if (totalCents <= 0 || weightsCents.length === 0) return weightsCents.map(() => 0);
  const sumWeights = weightsCents.reduce((a, b) => a + b, 0);
  if (sumWeights <= 0) {
    const res = weightsCents.map(() => 0);
    res[0] = totalCents;
    return res;
  }
  const shares = weightsCents.map((w) => Math.floor((totalCents * w) / sumWeights));
  let remainder = totalCents - shares.reduce((a, b) => a + b, 0);
  for (let i = shares.length - 1; i >= 0 && remainder > 0; i -= 1) {
    if (weightsCents[i] > 0) {
      shares[i] += 1;
      remainder -= 1;
    }
  }
  return shares;
}

/**
 * Computes mathematically exact integer-cent totals, item discounts, other expenses
 * (deliveryFee/surcharge) and payments/troco so vNF === vProd - vDesc + vOutro and
 * sum(vPag) - vTroco === vNF to the exact cent.
 */
function normalizeSaleFiscalMath(sale) {
  const rawItems = Array.isArray(sale.items) ? sale.items : [];
  const itemRows = rawItems.map((line) => {
    const qty = Number(line.qty) > 0 ? Number(line.qty) : 1;
    const unitPrice = Number(line.unitPrice) > 0 ? Number(line.unitPrice) : 0;
    const grossCents = Math.max(1, Math.round(qty * unitPrice * 100));
    const explicitLineDescCents = Math.max(0, Math.round((Number(line.lineDiscount) || 0) * 100));
    return {
      line,
      qty,
      unitPrice,
      grossCents,
      descCents: Math.min(grossCents - 1, explicitLineDescCents),
      outroCents: 0,
    };
  });

  const sumProdCents = itemRows.reduce((acc, r) => acc + r.grossCents, 0);
  const sumExplicitLineDesc = itemRows.reduce((acc, r) => acc + r.descCents, 0);

  // No PDV (pos-calculator.ts), sale.discountAmount é o desconto GLOBAL do pedido
  // aplicado ADICIONALMENTE sobre o subtotal já descontado por item (lineDiscount).
  const saleOrderDiscountCents = Math.max(
    0,
    Math.round((Number(sale.discountAmount ?? sale.discount) || 0) * 100)
  );
  const declaredExtraCents = Math.max(
    0,
    Math.round(
      ((Number(sale.deliveryFee) || 0) + (Number(sale.surchargeAmount) || 0)) * 100
    )
  );
  const declaredTotalCents =
    Number(sale.total) > 0 ? Math.round(Number(sale.total) * 100) : null;

  // Se a venda declarou total explícito menor do que (vProd - descontos + taxas), absorve a diferença como desconto adicional
  let combinedDiscountCents = sumExplicitLineDesc + saleOrderDiscountCents;
  if (declaredTotalCents !== null) {
    const impliedNetWithoutExtra = declaredTotalCents - declaredExtraCents;
    const impliedTotalDiscount = Math.max(0, sumProdCents - impliedNetWithoutExtra);
    if (impliedTotalDiscount > combinedDiscountCents) {
      combinedDiscountCents = impliedTotalDiscount;
    }
  }

  const maxAllowedDescCents = Math.max(0, sumProdCents - itemRows.length);
  const targetDescCents = Math.min(maxAllowedDescCents, combinedDiscountCents);

  const extraGlobalDescCents = Math.max(0, targetDescCents - sumExplicitLineDesc);
  if (extraGlobalDescCents > 0) {
    const availableWeights = itemRows.map((r) => Math.max(0, r.grossCents - r.descCents - 1));
    const extraShares = prorateCents(extraGlobalDescCents, availableWeights);
    itemRows.forEach((r, idx) => {
      r.descCents += extraShares[idx];
    });
  }

  const sumDescCents = itemRows.reduce((acc, r) => acc + r.descCents, 0);
  const netItemsCents = sumProdCents - sumDescCents;

  const residualExtraCents =
    declaredTotalCents !== null ? Math.max(0, declaredTotalCents - netItemsCents) : 0;
  const totalOutroCents = Math.max(declaredExtraCents, residualExtraCents);

  if (totalOutroCents > 0 && itemRows.length > 0) {
    const outroShares = prorateCents(
      totalOutroCents,
      itemRows.map((r) => r.grossCents)
    );
    itemRows.forEach((r, idx) => {
      r.outroCents = outroShares[idx];
    });
  }

  const sumOutroCents = itemRows.reduce((acc, r) => acc + r.outroCents, 0);
  const vNFCents = sumProdCents - sumDescCents + sumOutroCents;

  const rawPayments = Array.isArray(sale.payments) ? sale.payments : [];
  const payments = rawPayments
    .map((p) => ({
      code: paymentCode(p.method),
      amountCents: Math.round((Number(p.amount) || 0) * 100),
    }))
    .filter((p) => p.amountCents > 0);

  if (payments.length === 0) {
    payments.push({ code: '01', amountCents: vNFCents });
  }

  const sumPagCents = payments.reduce((acc, p) => acc + p.amountCents, 0);
  if (sumPagCents < vNFCents) {
    const deficit = vNFCents - sumPagCents;
    // Small rounding difference (<= 5 cents) adjusts first payment; larger deficit (e.g. fiado) adds Outros (99)
    if (deficit <= 5) {
      payments[0].amountCents += deficit;
    } else {
      payments.push({ code: '99', amountCents: deficit });
    }
  }

  const finalSumPagCents = payments.reduce((acc, p) => acc + p.amountCents, 0);
  const trocoCents = Math.max(0, finalSumPagCents - vNFCents);

  return {
    itemRows,
    sumProdCents,
    sumDescCents,
    sumOutroCents,
    vNFCents,
    payments,
    trocoCents,
  };
}

function resolveCrt(taxRegime) {
  if (taxRegime === 'mei') return '4';
  if (taxRegime === 'presumido' || taxRegime === 'real') return '3';
  return '1';
}

/**
 * Resolves Responsável Técnico (NT 2018.005 / SEFAZ Rejeição 972).
 * Uses env vars (NFCE_RESP_TEC_*) or enterprise fields when set,
 * falling back to the emitter's own valid CNPJ/contact data.
 */
function resolveRespTec(enterprise = {}) {
  const emitterCnpj = digitsOnly(enterprise.document || enterprise.cnpj).padStart(14, '0').slice(0, 14);
  const cnpj = digitsOnly(
    process.env.NFCE_RESP_TEC_CNPJ || enterprise.respTecCnpj || emitterCnpj
  ).slice(0, 14);
  const contato = String(
    process.env.NFCE_RESP_TEC_CONTATO ||
      enterprise.respTecContato ||
      enterprise.legalName ||
      enterprise.name ||
      'Suporte Tecnico'
  )
    .trim()
    .slice(0, 60);
  const email = String(
    process.env.NFCE_RESP_TEC_EMAIL || enterprise.respTecEmail || enterprise.email || 'suporte@erpminimals.com.br'
  )
    .trim()
    .slice(0, 60);
  const rawPhone = digitsOnly(
    process.env.NFCE_RESP_TEC_TELEFONE || enterprise.respTecTelefone || enterprise.phone || ''
  );
  const telefone = rawPhone.length >= 10 && rawPhone.length <= 11 ? rawPhone : '11999999999';

  return {
    cnpj: cnpj.length === 14 ? cnpj : emitterCnpj,
    contato: contato.length >= 2 ? contato : 'Suporte Tecnico',
    email: email.includes('@') ? email : 'suporte@erpminimals.com.br',
    telefone,
  };
}

function computeMod11Dv(base43) {
  let weight = 2;
  let sum = 0;
  for (let i = base43.length - 1; i >= 0; i -= 1) {
    sum += Number(base43[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const mod11 = sum % 11;
  return mod11 === 0 || mod11 === 1 ? 0 : 11 - mod11;
}

function buildInfNFeId({ cUF, aamm, cnpj, mod, serie, nNF, tpEmis, cNF }) {
  const base = `${cUF}${aamm}${cnpj}${mod}${serie}${nNF}${tpEmis}${cNF}`;
  const dv = computeMod11Dv(base);
  return `NFe${base}${dv}`;
}

function buildIcmsXml({ origin, cstOrCsosn, crt }) {
  const orig = escapeXml(String(origin ?? 0));
  const code = digitsOnly(cstOrCsosn);

  // Regime Normal (CRT 3) -> CST (2 digits)
  if (crt === '3') {
    const cst = code.padStart(2, '0').slice(0, 2);
    if (cst === '00') {
      return `<ICMS><ICMS00><orig>${orig}</orig><CST>00</CST><modBC>3</modBC><vBC>0.00</vBC><pICMS>0.00</pICMS><vICMS>0.00</vICMS></ICMS00></ICMS>`;
    }
    if (cst === '20') {
      return `<ICMS><ICMS20><orig>${orig}</orig><CST>20</CST><modBC>3</modBC><pRedBC>0.00</pRedBC><vBC>0.00</vBC><pICMS>0.00</pICMS><vICMS>0.00</vICMS></ICMS20></ICMS>`;
    }
    if (cst === '40' || cst === '41' || cst === '50') {
      return `<ICMS><ICMS40><orig>${orig}</orig><CST>${cst}</CST></ICMS40></ICMS>`;
    }
    if (cst === '60') {
      return `<ICMS><ICMS60><orig>${orig}</orig><CST>60</CST><vBCSTRet>0.00</vBCSTRet><pST>0.00</pST><vICMSSubstituto>0.00</vICMSSubstituto><vICMSSTRet>0.00</vICMSSTRet></ICMS60></ICMS>`;
    }
    return `<ICMS><ICMS90><orig>${orig}</orig><CST>90</CST></ICMS90></ICMS>`;
  }

  // Simples Nacional / MEI (CRT 1 ou 4) -> CSOSN (3 digits)
  const csosn = code || '102';
  if (csosn === '101') {
    return `<ICMS><ICMSSN101><orig>${orig}</orig><CSOSN>101</CSOSN><pCredSN>0.00</pCredSN><vCredICMSSN>0.00</vCredICMSSN></ICMSSN101></ICMS>`;
  }
  if (csosn === '500') {
    return `<ICMS><ICMSSN500><orig>${orig}</orig><CSOSN>500</CSOSN><vBCSTRet>0.00</vBCSTRet><pST>0.00</pST><vICMSSubstituto>0.00</vICMSSubstituto><vICMSSTRet>0.00</vICMSSTRet></ICMSSN500></ICMS>`;
  }
  if (csosn === '102' || csosn === '103' || csosn === '300' || csosn === '400') {
    return `<ICMS><ICMSSN102><orig>${orig}</orig><CSOSN>${csosn}</CSOSN></ICMSSN102></ICMS>`;
  }
  return `<ICMS><ICMSSN900><orig>${orig}</orig><CSOSN>${csosn}</CSOSN></ICMSSN900></ICMS>`;
}

/**
 * Builds official NFC-e QR Code v2 URL (NT 2018.005 online emission).
 * Format: {qrCodeBaseUrl}?p={chNFe}|2|{tpAmb}|{cIdTokenSemZeros}|{SHA1(params+cscToken).toUpperCase()}
 */
function buildQrCodeV2Url({ qrCodeBaseUrl, chNFe, tpAmb, cscId, cscToken }) {
  const cleanId = String(Number(digitsOnly(cscId || '1')) || 1);
  const cleanToken = String(cscToken || '00000000-0000-0000-0000-000000000000').trim();
  const baseParams = `${chNFe}|2|${tpAmb}|${cleanId}`;
  const hash = crypto
    .createHash('sha1')
    .update(`${baseParams}${cleanToken}`, 'utf8')
    .digest('hex')
    .toUpperCase();
  const sep = qrCodeBaseUrl.includes('?') ? '&' : '?';
  return `${qrCodeBaseUrl}${sep}p=${baseParams}|${hash}`;
}

const UF_OFFSET_MINUTES = {
  AC: -300,
  AM: -240,
  MT: -240,
  MS: -240,
  RO: -240,
  RR: -240,
};

function getBrazilOffsetMinutes(uf) {
  const code = String(uf || 'PR').toUpperCase();
  return UF_OFFSET_MINUTES[code] ?? -180;
}

function formatOffsetStr(offsetMinutes) {
  const sign = offsetMinutes <= 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

/**
 * Formats a Date into SEFAZ dhEmi (`YYYY-MM-DDTHH:mm:ss-03:00`) using the
 * emitter UF's real local wall-clock time (never UTC clock with `-03:00` slapped on).
 */
function formatBrazilDhEmi(dateInput, uf) {
  const raw = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  const safe = Number.isNaN(raw.getTime()) ? new Date() : raw;
  const offsetMin = getBrazilOffsetMinutes(uf);
  const shifted = new Date(safe.getTime() + offsetMin * 60_000);

  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mi = String(shifted.getUTCMinutes()).padStart(2, '0');
  const ss = String(shifted.getUTCSeconds()).padStart(2, '0');

  return {
    dhEmi: `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}${formatOffsetStr(offsetMin)}`,
    aamm: `${String(yyyy).slice(2)}${mm}`,
  };
}

const ST_CST_CSOSN_CODES = new Set(['500', '201', '202', '203', '60', '10', '30', '70']);
const NFCE_ST_CFOPS = new Set(['5405', '5656']);
const NFCE_NORMAL_CFOPS = new Set(['5101', '5102', '5103', '5104', '5115', '5933']);

/**
 * Ensures NFC-e (mod 65) CFOP is always compatible with the product's CSOSN/CST,
 * preventing SEFAZ rejection "CFOP nao permitido para o CSOSN informado".
 * - CSOSN 500 / CST 60 (ST) -> requires ST CFOP (defaults to 5405).
 * - CSOSN 102/103/300/400 / non-ST -> requires non-ST CFOP (defaults to 5102).
 */
function resolveSafeNfceCfop(cfopRaw, cstOrCsosn) {
  const cfop = digitsOnly(cfopRaw).slice(0, 4);
  const code = digitsOnly(cstOrCsosn);

  if (ST_CST_CSOSN_CODES.has(code)) {
    return NFCE_ST_CFOPS.has(cfop) ? cfop : '5405';
  }

  return NFCE_NORMAL_CFOPS.has(cfop) ? cfop : '5102';
}

function buildNfceXml(input) {
  const env = input.environment === 'production' ? 'production' : 'homologation';
  const tpAmb = env === 'production' ? '1' : '2';
  const enterprise = input.enterprise || {};
  const sale = input.sale || {};
  const productsById = {};
  (input.products || []).forEach((p) => {
    productsById[p.id || p.productId] = p;
  });

  const cnpj = digitsOnly(enterprise.document || enterprise.cnpj).padStart(14, '0').slice(0, 14);
  const uf = String(enterprise.state || enterprise.uf || 'PR').trim().toUpperCase();
  const cUF = UF_IBGE[uf] || '41';
  const crt = resolveCrt(enterprise.taxRegime);

  let ufUrls;
  try {
    ufUrls = resolveNfceEndpoint(uf, env);
  } catch {
    ufUrls = resolveNfceEndpoint('PR', env);
  }

  const cityIbge = digitsOnly(enterprise.cityIbgeCode);
  const cMunFG = cityIbge.length === 7 ? cityIbge : UF_CAPITAL_IBGE[uf] || `${cUF}06902`;

  const serieNum = Math.max(1, Number(digitsOnly(enterprise.nfceSeries || '1')) || 1);
  const seriePadded = String(serieNum).padStart(3, '0');
  const nNFNum = Number(input.nNF) > 0 ? Number(input.nNF) : Math.floor(1 + Math.random() * 899999);
  const nNFPadded = String(nNFNum).padStart(9, '0');
  const cNF = String(Math.floor(10000000 + Math.random() * 89999999)).slice(0, 8);

  // SEFAZ exige dhEmi dentro de ±5 minutos do horário de recebimento no fuso local da UF.
  // Usar hora atual do servidor na emissão/reemissão (ou input.issuedAt em testes).
  const emissionDate = input.issuedAt ? new Date(input.issuedAt) : new Date();
  const { dhEmi, aamm } = formatBrazilDhEmi(emissionDate, uf);

  const infId = buildInfNFeId({
    cUF,
    aamm,
    cnpj,
    mod: '65',
    serie: seriePadded,
    nNF: nNFPadded,
    tpEmis: '1',
    cNF,
  });
  const chNFe = infId.replace(/^NFe/, '');
  const cDV = chNFe.slice(-1);

  const ide = {
    cUF,
    cNF,
    natOp: 'VENDA',
    mod: '65',
    serie: String(serieNum),
    nNF: String(nNFNum),
    dhEmi,
    tpNF: '1',
    idDest: '1',
    cMunFG,
    tpImp: '4',
    tpEmis: '1',
    cDV,
    tpAmb,
    finNFe: '1',
    indFinal: '1',
    indPres: '1',
    procEmi: '0',
    verProc: 'ERP-Minimals-4.0',
  };

  const fiscalMath = normalizeSaleFiscalMath(sale);

  const detXml = fiscalMath.itemRows
    .map((row, index) => {
      const { line, qty, unitPrice, grossCents, descCents, outroCents } = row;
      const product = productsById[line.productId] || {};

      const ncm = digitsOnly(product.ncm || '21069090').padStart(8, '0').slice(0, 8);
      const origin = product.origin ?? 0;
      const cstOrCsosn = resolveSafeNfceCsosn(product.cstOrCsosn, crt);
      const cfop = resolveSafeNfceCfop(product.cfopSaleDefault, cstOrCsosn);
      const unit = String(product.commercialUnit || product.unit || 'UN').slice(0, 6);
      const vProd = moneyStr(grossCents / 100);
      const vDescTag = descCents > 0 ? `<vDesc>${moneyStr(descCents / 100)}</vDesc>` : '';
      const vOutroTag = outroCents > 0 ? `<vOutro>${moneyStr(outroCents / 100)}</vOutro>` : '';
      const xProd =
        tpAmb === '2' && index === 0
          ? HOMOLOGATION_ITEM_DESC
          : String(line.productName || product.name || 'Item').slice(0, 120);

      const icmsXml = buildIcmsXml({ origin, cstOrCsosn, crt, vProd });
      const pisXml =
        '<PIS><PISOutr><CST>49</CST><vBC>0.00</vBC><pPIS>0.00</pPIS><vPIS>0.00</vPIS></PISOutr></PIS>';
      const cofinsXml =
        '<COFINS><COFINSOutr><CST>49</CST><vBC>0.00</vBC><pCOFINS>0.00</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS>';

      return `<det nItem="${index + 1}"><prod><cProd>${escapeXml(product.sku || line.productId || index + 1)}</cProd><cEAN>SEM GTIN</cEAN><xProd>${escapeXml(xProd)}</xProd><NCM>${escapeXml(ncm)}</NCM><CFOP>${escapeXml(cfop)}</CFOP><uCom>${escapeXml(unit)}</uCom><qCom>${qtyStr(qty)}</qCom><vUnCom>${unitPriceStr(unitPrice)}</vUnCom><vProd>${vProd}</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>${escapeXml(unit)}</uTrib><qTrib>${qtyStr(qty)}</qTrib><vUnTrib>${unitPriceStr(unitPrice)}</vUnTrib>${vDescTag}${vOutroTag}<indTot>1</indTot></prod><imposto>${icmsXml}${pisXml}${cofinsXml}</imposto></det>`;
    })
    .join('');

  const pagXml = fiscalMath.payments
    .map((p) => {
      const xPagTag = p.code === '99' ? '<xPag>Outros</xPag>' : '';
      let cardTag = '';
      if (p.code === '03' || p.code === '04') {
        cardTag = '<card><tpIntegra>2</tpIntegra><tBand>99</tBand></card>';
      } else if (p.code === '17') {
        cardTag = '<card><tpIntegra>2</tpIntegra></card>';
      }
      return `<detPag><indPag>0</indPag><tPag>${p.code}</tPag>${xPagTag}<vPag>${moneyStr(p.amountCents / 100)}</vPag>${cardTag}</detPag>`;
    })
    .join('');

  const vTrocoTag =
    fiscalMath.trocoCents > 0 ? `<vTroco>${moneyStr(fiscalMath.trocoCents / 100)}</vTroco>` : '';

  const vProdTotal = moneyStr(fiscalMath.sumProdCents / 100);
  const vDesc = moneyStr(fiscalMath.sumDescCents / 100);
  const vOutro = moneyStr(fiscalMath.sumOutroCents / 100);
  const vNF = moneyStr(fiscalMath.vNFCents / 100);

  const qrCodeUrl = buildQrCodeV2Url({
    qrCodeBaseUrl: ufUrls.qrCodeBaseUrl,
    chNFe,
    tpAmb,
    cscId: input.csc?.cscId,
    cscToken: input.csc?.cscToken,
  });

  const destDoc = digitsOnly(sale.customerDocument);
  let destXml = '';
  if (destDoc.length === 11) {
    destXml = `<dest><CPF>${destDoc}</CPF><indIEDest>9</indIEDest></dest>`;
  } else if (destDoc.length === 14) {
    destXml = `<dest><CNPJ>${destDoc}</CNPJ><indIEDest>9</indIEDest></dest>`;
  }

  const ie = digitsOnly(enterprise.stateRegistration) || 'ISENTO';
  const cep = digitsOnly(enterprise.zipCode).padStart(8, '0').slice(0, 8);
  const respTec = resolveRespTec(enterprise);
  const infRespTecXml = `<infRespTec><CNPJ>${respTec.cnpj}</CNPJ><xContato>${escapeXml(respTec.contato)}</xContato><email>${escapeXml(respTec.email)}</email><fone>${respTec.telefone}</fone></infRespTec>`;

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<NFe xmlns="http://www.portalfiscal.inf.br/nfe">` +
    `<infNFe Id="${infId}" versao="4.00">` +
    `<ide><cUF>${ide.cUF}</cUF><cNF>${ide.cNF}</cNF><natOp>${ide.natOp}</natOp><mod>${ide.mod}</mod><serie>${ide.serie}</serie><nNF>${ide.nNF}</nNF><dhEmi>${ide.dhEmi}</dhEmi><tpNF>${ide.tpNF}</tpNF><idDest>${ide.idDest}</idDest><cMunFG>${ide.cMunFG}</cMunFG><tpImp>${ide.tpImp}</tpImp><tpEmis>${ide.tpEmis}</tpEmis><cDV>${ide.cDV}</cDV><tpAmb>${ide.tpAmb}</tpAmb><finNFe>${ide.finNFe}</finNFe><indFinal>${ide.indFinal}</indFinal><indPres>${ide.indPres}</indPres><procEmi>${ide.procEmi}</procEmi><verProc>${ide.verProc}</verProc></ide>` +
    `<emit><CNPJ>${cnpj}</CNPJ><xNome>${escapeXml(enterprise.legalName || enterprise.name || 'EMPRESA')}</xNome><enderEmit><xLgr>${escapeXml(enterprise.address || 'RUA PRINCIPAL')}</xLgr><nro>${escapeXml(enterprise.addressNumber || 'S/N')}</nro><xBairro>${escapeXml(enterprise.neighborhood || 'CENTRO')}</xBairro><cMun>${ide.cMunFG}</cMun><xMun>${escapeXml(enterprise.city || 'MUNICIPIO')}</xMun><UF>${escapeXml(uf)}</UF><CEP>${cep}</CEP><cPais>1058</cPais><xPais>BRASIL</xPais></enderEmit><IE>${escapeXml(ie)}</IE><CRT>${crt}</CRT></emit>` +
    `${destXml}` +
    `${detXml}` +
    `<total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>${vProdTotal}</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>${vDesc}</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>${vOutro}</vOutro><vNF>${vNF}</vNF></ICMSTot></total>` +
    `<transp><modFrete>9</modFrete></transp>` +
    `<pag>${pagXml}${vTrocoTag}</pag>` +
    `${infRespTecXml}` +
    `</infNFe>` +
    `<infNFeSupl><qrCode><![CDATA[${qrCodeUrl}]]></qrCode><urlChave>${escapeXml(ufUrls.urlChave)}</urlChave></infNFeSupl>` +
    `</NFe>`;

  return { xml, chNFe, qrCodeUrl, qrCodePayload: qrCodeUrl, ide };
}

module.exports = {
  buildNfceXml,
  buildInfNFeId,
  buildQrCodeV2Url,
  computeMod11Dv,
  formatBrazilDhEmi,
  resolveSafeNfceCfop,
  resolveSafeNfceCsosn,
  normalizeSaleFiscalMath,
  resolveCrt,
  resolveRespTec,
  unitPriceStr,
  HOMOLOGATION_ITEM_DESC,
};
