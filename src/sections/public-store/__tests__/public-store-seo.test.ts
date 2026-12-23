import type { PublicStorefront } from 'src/api/firestore/online-orders';

import { it, expect, describe } from 'vitest';

import { serializeJsonLd, buildStoreJsonLd, buildProductJsonLd } from '../public-store-seo-head';

// ----------------------------------------------------------------------

const ORIGIN = 'https://loja.exemplo.com';

const store: PublicStorefront = {
  storeName: 'Super Açaí',
  isOpen: true,
  estimatedMinutes: 30,
  deliveryFee: 5,
  acceptDelivery: true,
  acceptPickup: true,
  paymentMethodsOnDelivery: ['pix'],
  products: [
    { id: 'p1', name: 'Açaí 500ml', category: 'Açaí', salePrice: 22, description: 'Puro' },
    { id: 'p2', name: 'Suco', category: 'Bebidas', salePrice: 8.5 },
    { id: 'p3', name: 'Colher', salePrice: 1 },
  ],
};

describe('public store JSON-LD builders', () => {
  it('builds FoodEstablishment with hasMenu and OrderAction', () => {
    const ld = buildStoreJsonLd(store, 'super-acai', ORIGIN);

    expect(ld['@type']).toBe('FoodEstablishment');
    expect(ld.url).toBe(`${ORIGIN}/p/super-acai`);
    expect(ld.hasMenu['@type']).toBe('Menu');
    expect(ld.potentialAction['@type']).toBe('OrderAction');
    expect(ld.potentialAction.target.urlTemplate).toBe(
      `${ORIGIN}/p/super-acai?utm_source=search_action`
    );
  });

  it('groups menu items by category and derives servesCuisine from real categories', () => {
    const ld = buildStoreJsonLd(store, 'super-acai', ORIGIN);

    expect(ld.hasMenu.hasMenuSection.map((section) => section.name)).toEqual([
      'Açaí',
      'Bebidas',
      'Cardápio',
    ]);
    expect(ld.hasMenu.hasMenuSection[1].hasMenuItem[0]).toMatchObject({
      '@type': 'MenuItem',
      name: 'Suco',
      offers: { priceCurrency: 'BRL', price: '8.50', availability: 'https://schema.org/InStock' },
    });
    expect(ld.servesCuisine).toEqual(['Açaí', 'Bebidas']);
  });

  it('builds Product JSON-LD with BRL Offer', () => {
    const ld = buildProductJsonLd(store, store.products[0], 'super-acai', 'acai-500ml', ORIGIN);

    expect(ld['@type']).toBe('Product');
    expect(ld.url).toBe(`${ORIGIN}/p/super-acai/produto/acai-500ml`);
    expect(ld.offers.priceCurrency).toBe('BRL');
    expect(ld.offers.price).toBe('22.00');
    expect(ld.offers.availability).toBe('https://schema.org/InStock');
  });

  it('marks offers as PreOrder while the store is closed', () => {
    const closed = { ...store, isOpen: false };

    expect(
      buildProductJsonLd(closed, store.products[0], 'super-acai', 'acai-500ml', ORIGIN).offers
        .availability
    ).toBe('https://schema.org/PreOrder');
  });

  it('escapes "<" so store content cannot break out of the script tag', () => {
    const hostile = { ...store, storeName: '</script><script>alert(1)</script>' };
    const ld = buildStoreJsonLd(hostile, 'super-acai', ORIGIN);
    const serialized = serializeJsonLd(ld);

    expect(serialized).not.toContain('<');
    expect(serialized).toContain('\\u003c/script>');
    expect(JSON.parse(serialized)).toEqual(ld);
  });
});
