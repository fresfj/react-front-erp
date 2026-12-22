import type {
  PublicStorefrontProduct,
  PublicStorefrontComplementGroup,
} from 'src/api/firestore/online-orders';

import { it, expect, describe } from 'vitest';

import { selectSmartUpsellProducts } from '../public-upsell-engine';

// ----------------------------------------------------------------------

const catalog: PublicStorefrontProduct[] = [
  { id: 'acai-1', name: 'Açaí 500ml', category: 'Açaí', salePrice: 30, featured: true },
  { id: 'acai-2', name: 'Açaí 700ml', category: 'Açaí', salePrice: 40 },
  { id: 'acai-3', name: 'Monte seu Açaí', category: 'Açaí', salePrice: 32 },
  { id: 'beb-1', name: 'Água Mineral', category: 'Bebidas', salePrice: 5, featured: true },
  { id: 'beb-2', name: 'Guaraná Lata', category: 'Bebidas', salePrice: 7 },
  { id: 'beb-3', name: 'Suco Natural', category: 'Bebidas', salePrice: 10 },
  {
    id: 'sob-1',
    name: 'Brownie Recheado',
    category: 'Sobremesas',
    salePrice: 12,
    promoActive: true,
  },
];

const groups: PublicStorefrontComplementGroup[] = [
  {
    id: 'g-req',
    name: 'Escolha os acompanhamentos',
    required: true,
    allowMultiple: true,
    minSelections: 1,
    maxSelections: 3,
    allowRepeat: false,
    pricingMode: 'per_option',
    uniformPrice: 0,
    sortOrder: 0,
    active: true,
    productIds: ['acai-3'],
    options: [{ id: 'o-1', name: 'Granola', price: 0, active: true }],
  },
];

describe('selectSmartUpsellProducts', () => {
  it('nunca sugere produtos já presentes na sacola nem itens com complementos obrigatórios', () => {
    const result = selectSmartUpsellProducts({
      products: catalog,
      cartLines: [{ productId: 'acai-1', unitPrice: 30 }],
      complementGroups: groups,
      limit: 6,
    });

    const ids = result.map((p) => p.id);
    expect(ids).not.toContain('acai-1');
    expect(ids).not.toContain('acai-3');
  });

  it('prioriza categorias complementares ausentes na sacola e diversifica até 2 itens por categoria', () => {
    const result = selectSmartUpsellProducts({
      products: catalog,
      cartLines: [{ productId: 'acai-1', unitPrice: 30 }],
      complementGroups: groups,
      limit: 4,
    });

    expect(result.map((p) => p.id)).toEqual(['beb-1', 'sob-1', 'beb-2', 'acai-2']);
  });

  it('funciona com sacola vazia excluindo complementos obrigatórios', () => {
    const result = selectSmartUpsellProducts({
      products: catalog,
      cartLines: [],
      complementGroups: groups,
      limit: 4,
    });
    expect(result.map((p) => p.id)).not.toContain('acai-3');
    expect(result).toHaveLength(4);
  });
});
