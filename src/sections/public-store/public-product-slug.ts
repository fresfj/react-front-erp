import type { PublicStorefrontProduct } from 'src/api/firestore/online-orders';

// ----------------------------------------------------------------------

type ProductIdentity = Pick<PublicStorefrontProduct, 'id' | 'name'>;

export function slugifyText(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildProductSlug(
  product: ProductIdentity,
  allProducts?: ProductIdentity[]
): string {
  const base = slugifyText(product.name) || product.id;
  if (!allProducts || allProducts.length <= 1) return base;

  const hasCollision = allProducts.some(
    (other) => other.id !== product.id && (slugifyText(other.name) || other.id) === base
  );

  if (!hasCollision) return base;

  const suffix = product.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toLowerCase() || 'item';
  return `${base}-${suffix}`;
}

export function findProductBySlugOrId<T extends ProductIdentity>(
  products: T[],
  slugOrId: string
): T | null {
  let decoded = String(slugOrId || '');
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // keep raw string if malformed URI component
  }
  const raw = decoded.trim();
  if (!raw || products.length === 0) return null;

  const byId = products.find((p) => p.id === raw);
  if (byId) return byId;

  const normalized = slugifyText(raw);
  if (!normalized) return null;

  const byExactSlug = products.find((p) => buildProductSlug(p, products) === normalized);
  if (byExactSlug) return byExactSlug;

  return products.find((p) => slugifyText(p.name) === normalized) ?? null;
}
