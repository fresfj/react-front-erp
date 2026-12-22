import type {
  PublicStorefrontProduct,
  PublicStorefrontComplementGroup,
} from 'src/api/firestore/online-orders';

import type { PublicCartLine } from './public-cart-context';

// ----------------------------------------------------------------------

type SmartUpsellParams = {
  products: PublicStorefrontProduct[];
  cartLines: Array<Pick<PublicCartLine, 'productId' | 'unitPrice'>>;
  complementGroups?: PublicStorefrontComplementGroup[];
  limit?: number;
};

const MAX_PER_CATEGORY_PRIMARY_PASS = 2;

export function selectSmartUpsellProducts({
  products,
  cartLines,
  complementGroups = [],
  limit = 8,
}: SmartUpsellParams): PublicStorefrontProduct[] {
  if (!products.length || limit <= 0) return [];

  const cartProductIds = new Set(cartLines.map((line) => line.productId));

  const requiredComplementProductIds = new Set<string>();
  complementGroups.forEach((group) => {
    if (group.active === false || !group.required) return;
    if (!group.options.some((opt) => opt.active)) return;
    group.productIds.forEach((pid) => requiredComplementProductIds.add(pid));
  });

  const cartCategories = new Set<string>();
  products.forEach((product) => {
    if (cartProductIds.has(product.id) && product.category) {
      cartCategories.add(product.category.trim().toLowerCase());
    }
  });

  const avgCartUnitPrice =
    cartLines.length > 0
      ? cartLines.reduce((acc, line) => acc + (Number(line.unitPrice) || 0), 0) / cartLines.length
      : 0;

  const candidates = products.filter(
    (product) => !cartProductIds.has(product.id) && !requiredComplementProductIds.has(product.id)
  );

  const scored = candidates
    .map((product) => {
      let score = 0;
      const catKey = (product.category || '').trim().toLowerCase();

      if (catKey && !cartCategories.has(catKey)) score += 40;
      if (product.featured) score += 20;
      if (product.promoActive) score += 15;
      if (
        avgCartUnitPrice > 0 &&
        product.salePrice > 0 &&
        product.salePrice <= avgCartUnitPrice * 0.65
      ) {
        score += 15;
      }

      return { product, catKey: catKey || '__uncategorized__', score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.product.salePrice !== b.product.salePrice) {
        return a.product.salePrice - b.product.salePrice;
      }
      return a.product.name.localeCompare(b.product.name, 'pt-BR');
    });

  const picked: PublicStorefrontProduct[] = [];
  const overflow: PublicStorefrontProduct[] = [];
  const categoryCounts = new Map<string, number>();

  scored.forEach(({ product, catKey }) => {
    const count = categoryCounts.get(catKey) || 0;
    if (count < MAX_PER_CATEGORY_PRIMARY_PASS) {
      picked.push(product);
      categoryCounts.set(catKey, count + 1);
    } else {
      overflow.push(product);
    }
  });

  return [...picked, ...overflow].slice(0, limit);
}
