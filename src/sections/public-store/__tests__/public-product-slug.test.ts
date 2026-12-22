import { it, expect, describe } from 'vitest';

import {
  slugifyText,
  buildProductSlug,
  findProductBySlugOrId,
} from '../public-product-slug';

// ----------------------------------------------------------------------

describe('public-product-slug', () => {
  it('normaliza acentos, símbolos e espaços para slug amigável', () => {
    expect(
      slugifyText('2x Açaí Ninho Trufado 500ml (Paçoca, Ninho e Creme de Avelã)')
    ).toBe('2x-acai-ninho-trufado-500ml-pacoca-ninho-e-creme-de-avela');
  });

  it('mantém slug limpo quando nome é único na loja e desambigua quando há duplicados', () => {
    const uniqueList = [
      { id: 'prod-111111', name: 'Açaí 500ml' },
      { id: 'prod-222222', name: 'Açaí 700ml' },
    ];
    expect(buildProductSlug(uniqueList[0], uniqueList)).toBe('acai-500ml');

    const dupList = [
      { id: 'abc12345', name: 'Açaí 500ml' },
      { id: 'def67890', name: 'Açaí 500ml' },
    ];
    expect(buildProductSlug(dupList[0], dupList)).toBe('acai-500ml-abc123');
    expect(buildProductSlug(dupList[1], dupList)).toBe('acai-500ml-def678');
  });

  it('resolve produto tanto por slug amigável quanto por ID bruto', () => {
    const products = [
      { id: 'p-1', name: 'Açaí Bombom 500ml' },
      { id: 'p-2', name: 'Suco de Cupuaçu' },
    ];

    expect(findProductBySlugOrId(products, 'acai-bombom-500ml')?.id).toBe('p-1');
    expect(findProductBySlugOrId(products, 'p-2')?.id).toBe('p-2');
    expect(findProductBySlugOrId(products, 'inexistente')).toBeNull();
    expect(findProductBySlugOrId(products, '%E0%A4%A')).toBeNull();
    expect(findProductBySlugOrId(products, '%%%')).toBeNull();
  });
});
