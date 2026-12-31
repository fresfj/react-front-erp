import type { WaiterProduct } from '@/api/products';
import { getEffectiveProductPrice } from '@/lib/product-price';
import { roundMoney } from '@/lib/table-menu';
import {
  getTableDraft,
  setTableDraft,
  type DraftCartItem,
  type DraftComplement,
} from '@/state/table-draft';

// ----------------------------------------------------------------------

function selectionKey(complements: DraftComplement[] | undefined): string {
  return (complements ?? [])
    .map((c) => `${c.groupId}:${c.optionId}`)
    .sort()
    .join(',');
}

export function addProductToTableCart(
  tableId: string,
  product: WaiterProduct,
  complementSelections: DraftComplement[]
): void {
  const { effectivePrice } = getEffectiveProductPrice(product);
  const complementsTotal = complementSelections.reduce((acc, c) => acc + c.price, 0);
  const unitPrice = roundMoney(effectivePrice + complementsTotal);
  const prev = getTableDraft(tableId).cart;
  const selKey = selectionKey(complementSelections);

  const existingIdx = prev.findIndex((item) => {
    if (item.productId !== product.id) return false;
    return selectionKey(item.complements) === selKey;
  });

  if (existingIdx >= 0) {
    const cart = prev.map((item, idx) => {
      if (idx !== existingIdx) return item;
      const qty = item.qty + 1;
      return { ...item, qty, lineTotal: roundMoney(item.unitPrice * qty) };
    });
    setTableDraft(tableId, { cart });
    return;
  }

  const key = `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const next: DraftCartItem = {
    key,
    productId: product.id,
    productName: product.name,
    productSku: product.sku,
    unit: product.unit,
    qty: 1,
    unitPrice,
    lineTotal: unitPrice,
    complements: complementSelections.length > 0 ? complementSelections : undefined,
  };
  setTableDraft(tableId, { cart: [...prev, next] });
}

export function changeTableCartQty(tableId: string, key: string, delta: number): void {
  const cart = getTableDraft(tableId)
    .cart.map((item) => {
      if (item.key !== key) return item;
      const qty = item.qty + delta;
      if (qty <= 0) return null;
      return { ...item, qty, lineTotal: roundMoney(item.unitPrice * qty) };
    })
    .filter((item): item is DraftCartItem => item !== null);
  setTableDraft(tableId, { cart });
}
