import type {
  PublicStorefront,
  OnlineOrderDraftPayload,
  PublicStorefrontProduct,
  OnlinePayOnDeliveryMethod,
  OnlineOrderPaymentChannel,
} from 'src/api/firestore/online-orders';

import { buildCartLineKey } from 'src/sections/inventory/product/complement-rules';

import type { PublicCartLine } from './public-cart-context';
import type { SavedCustomerAddress } from './public-customer-profile';

// ----------------------------------------------------------------------

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/** O preço do rascunho já foi validado no servidor; o catálogo local só fornece a imagem. */
export function mapDraftToCartLines(
  draft: OnlineOrderDraftPayload,
  catalog: PublicStorefrontProduct[]
): PublicCartLine[] {
  const linesByKey = new Map<string, PublicCartLine>();

  draft.items.forEach((item) => {
    if (!item.productId || !(item.qty > 0)) return;

    const complements = item.complements?.length ? item.complements : undefined;
    const notes = item.notes?.trim() || undefined;
    const lineKey = buildCartLineKey(item.productId, complements, notes);

    const existing = linesByKey.get(lineKey);
    if (existing) {
      linesByKey.set(lineKey, { ...existing, qty: existing.qty + item.qty });
      return;
    }

    const complementsTotal = (complements ?? []).reduce((sum, c) => sum + c.unitPrice * c.qty, 0);
    linesByKey.set(lineKey, {
      lineKey,
      productId: item.productId,
      name: item.name,
      baseUnitPrice: roundMoney(item.unitPrice - complementsTotal),
      unitPrice: item.unitPrice,
      qty: item.qty,
      imageUrl: catalog.find((product) => product.id === item.productId)?.imageUrl,
      complements,
      notes,
    });
  });

  return Array.from(linesByKey.values());
}

export function resolveDraftDeliveryType(
  deliveryType: OnlineOrderDraftPayload['deliveryType'],
  store: Pick<PublicStorefront, 'acceptDelivery' | 'acceptPickup'>
): OnlineOrderDraftPayload['deliveryType'] | null {
  const accepted = deliveryType === 'delivery' ? store.acceptDelivery : store.acceptPickup;
  return accepted ? deliveryType : null;
}

export function resolveDraftPayment(
  method: OnlinePayOnDeliveryMethod | null | undefined,
  store: Pick<PublicStorefront, 'acceptOnlinePix' | 'pixKey' | 'paymentMethodsOnDelivery'>,
  isTableMode: boolean
): { channel: OnlineOrderPaymentChannel; method: OnlinePayOnDeliveryMethod } | null {
  if (!method) return null;
  if (method === 'pix' && !isTableMode && store.acceptOnlinePix && store.pixKey) {
    return { channel: 'online', method };
  }
  return store.paymentMethodsOnDelivery?.includes(method)
    ? { channel: 'on_delivery', method }
    : null;
}

export function mapDraftToSavedAddress(
  draft: OnlineOrderDraftPayload
): SavedCustomerAddress | null {
  const fields = draft.customerAddressFields;
  if (draft.deliveryType !== 'delivery' || !fields?.street || !fields.number) return null;
  return {
    id: `draft-${draft.draftId}`,
    label: 'Endereço do pedido',
    cep: fields.cep || '',
    street: fields.street,
    number: fields.number,
    complement: fields.complement || undefined,
    neighborhood: fields.neighborhood || '',
    city: fields.city || '',
    state: fields.state || '',
  };
}

// ----------------------------------------------------------------------
// Vínculo sacola -> rascunho. Sobrevive à navegação até o cardápio (que perde o `?draft=`),
// para o servidor continuar barrando o pedido se o rascunho for confirmado pelo chat.
// ----------------------------------------------------------------------

function linkedDraftKey(slug: string, tableCode: string): string {
  return `onlineStore:linkedDraft:v1:${slug}${tableCode ? `:mesa:${tableCode}` : ''}`;
}

export function readLinkedDraftId(slug: string, tableCode: string): string | null {
  try {
    return sessionStorage.getItem(linkedDraftKey(slug, tableCode));
  } catch {
    return null;
  }
}

export function saveLinkedDraftId(slug: string, tableCode: string, draftId: string): void {
  try {
    sessionStorage.setItem(linkedDraftKey(slug, tableCode), draftId);
  } catch {
    // ignore quota/private storage errors
  }
}

export function clearLinkedDraftId(slug: string, tableCode: string): void {
  try {
    sessionStorage.removeItem(linkedDraftKey(slug, tableCode));
  } catch {
    // ignore private storage errors
  }
}
