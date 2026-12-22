const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildNfceXml, formatBrazilDhEmi, resolveSafeNfceCfop } = require('./nfce-xml');

describe('resolveSafeNfceCfop', () => {
  it('enforces CFOP compatibility with CSOSN/CST for NFC-e', () => {
    assert.equal(resolveSafeNfceCfop('5102', '500'), '5405');
    assert.equal(resolveSafeNfceCfop('', '500'), '5405');
    assert.equal(resolveSafeNfceCfop('5405', '500'), '5405');
    assert.equal(resolveSafeNfceCfop('5405', '102'), '5102');
    assert.equal(resolveSafeNfceCfop('5101', '102'), '5101');
    assert.equal(resolveSafeNfceCfop('5102', '60'), '5405');
  });
});

describe('formatBrazilDhEmi', () => {
  it('converts UTC time to local Brazil wall clock instead of slapping -03:00 on UTC', () => {
    // 2026-12-22T21:12:00Z -> 18:12:00-03:00 in PA/PR/SP
    const brt = formatBrazilDhEmi('2026-12-22T21:12:00.000Z', 'PA');
    assert.equal(brt.dhEmi, '2026-12-22T18:12:00-03:00');
    assert.equal(brt.aamm, '2612');

    // Midnight UTC on Jan 1 is still Dec 31 in Brazil (-03:00)
    const yearBoundary = formatBrazilDhEmi('2027-01-01T01:30:00.000Z', 'SP');
    assert.equal(yearBoundary.dhEmi, '2026-12-31T22:30:00-03:00');
    assert.equal(yearBoundary.aamm, '2612');

    // AM uses -04:00
    const amt = formatBrazilDhEmi('2026-12-22T21:12:00.000Z', 'AM');
    assert.equal(amt.dhEmi, '2026-12-22T17:12:00-04:00');
  });
});

describe('buildNfceXml', () => {
  it('sets modelo 65, tpAmb 2 in homologation and valid local dhEmi', () => {
    const { xml } = buildNfceXml({
      environment: 'homologation',
      issuedAt: '2026-12-22T21:12:00.000Z',
      enterprise: {
        name: 'EMPRESA TESTE',
        document: '00000000000000',
        state: 'PA',
        nfceSeries: '1',
        city: 'Belem',
        address: 'Rua A',
        addressNumber: '1',
        neighborhood: 'Centro',
        zipCode: '66000000',
      },
      sale: {
        id: 'sale1',
        total: 10,
        subtotal: 10,
        discount: 0,
        createdAt: '2026-11-23T12:00:00.000Z',
        items: [
          {
            productId: 'p1',
            productName: 'Acai',
            qty: 1,
            unitPrice: 10,
          },
        ],
        payments: [{ method: 'pix', amount: 10 }],
      },
      products: [
        {
          id: 'p1',
          ncm: '21069090',
          origin: 0,
          cstOrCsosn: '102',
          cfopSaleDefault: '5102',
          unit: 'UN',
        },
      ],
      csc: { cscId: '1', cscToken: 'TEST' },
    });
    assert.match(xml, /<mod>65<\/mod>/);
    assert.match(xml, /<tpAmb>2<\/tpAmb>/);
    assert.match(xml, /<dhEmi>2026-12-22T18:12:00-03:00<\/dhEmi>/);
    assert.match(xml, /21069090/);
  });
});
