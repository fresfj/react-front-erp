import type {
  PublicStorefront,
  OnlineOrderDraftPayload,
  PublicStorefrontProduct,
  OnlinePayOnDeliveryMethod,
  OnlineOrderPaymentChannel,
} from 'src/api/firestore/online-orders';

import { formatCep } from 'src/utils/br-docs';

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

const DRAFT_ADDRESS_TEXT_KEYS = [
  'cep',
  'street',
  'number',
  'complement',
  'neighborhood',
  'city',
  'state',
  'reference',
] as const;

export type DraftDeliveryAddressPartialFields = Partial<
  Record<(typeof DRAFT_ADDRESS_TEXT_KEYS)[number], string>
>;

export type ExtractedDraftDeliveryAddress = {
  hasAddressData: boolean;
  isComplete: boolean;
  savedAddress: SavedCustomerAddress | null;
  partialFields: DraftDeliveryAddressPartialFields;
  incompleteNotice?: string;
};

const DRAFT_ADDRESS_REQUIRED_KEYS = ['street', 'number', 'neighborhood', 'city', 'state'] as const;

const DRAFT_ADDRESS_LABELS: Record<(typeof DRAFT_ADDRESS_REQUIRED_KEYS)[number], string> = {
  street: 'rua',
  number: 'número',
  neighborhood: 'bairro',
  city: 'cidade',
  state: 'UF',
};

/** O checkout só aceita UF com 2 letras; "Amazonas" ainda precisa ser revisado no formulário. */
function hasRequiredDraftField(
  partial: DraftDeliveryAddressPartialFields,
  key: (typeof DRAFT_ADDRESS_REQUIRED_KEYS)[number]
): boolean {
  return key === 'state' ? partial.state?.length === 2 : Boolean(partial[key]);
}

function trimDraftText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function pickDraftAddressPartialFields(
  raw: OnlineOrderDraftPayload['customerAddressFields']
): DraftDeliveryAddressPartialFields {
  if (!raw || typeof raw !== 'object') return {};
  const partial: DraftDeliveryAddressPartialFields = {};
  DRAFT_ADDRESS_TEXT_KEYS.forEach((key) => {
    const value = trimDraftText((raw as Record<string, unknown>)[key]);
    if (value) partial[key] = value;
  });
  return partial;
}

function buildIncompleteAddressNotice(
  partial: DraftDeliveryAddressPartialFields,
  customerAddress?: string | null
): string {
  const missing = DRAFT_ADDRESS_REQUIRED_KEYS.filter((key) => !hasRequiredDraftField(partial, key));
  const missingLabels = missing.map((key) => DRAFT_ADDRESS_LABELS[key]).join(', ');
  const freeText = trimDraftText(customerAddress);
  if (freeText) {
    return `O assistente registrou o endereço "${freeText}", mas faltam ${missingLabels}. Complete os dados de entrega no formulário.`;
  }
  return `O endereço do rascunho está incompleto (faltam ${missingLabels}). Complete os dados de entrega no formulário.`;
}

export function extractDraftDeliveryAddress(
  draft: OnlineOrderDraftPayload
): ExtractedDraftDeliveryAddress {
  const partialFields = pickDraftAddressPartialFields(draft.customerAddressFields);
  const freeTextAddress = trimDraftText(draft.customerAddress);
  const hasAddressData =
    Boolean(freeTextAddress) || Object.keys(partialFields).length > 0;
  const isComplete =
    draft.deliveryType === 'delivery' &&
    DRAFT_ADDRESS_REQUIRED_KEYS.every((key) => hasRequiredDraftField(partialFields, key));

  let savedAddress: SavedCustomerAddress | null = null;
  if (isComplete) {
    savedAddress = {
      id: `draft-${draft.draftId}`,
      label: 'Endereço do pedido',
      cep: partialFields.cep || '',
      street: partialFields.street!,
      number: partialFields.number!,
      complement: partialFields.complement || undefined,
      neighborhood: partialFields.neighborhood!,
      city: partialFields.city!,
      state: partialFields.state!,
    };
  }

  const incompleteNotice =
    draft.deliveryType === 'delivery' && hasAddressData && !isComplete
      ? buildIncompleteAddressNotice(partialFields, draft.customerAddress)
      : undefined;

  return {
    hasAddressData,
    isComplete,
    savedAddress,
    partialFields,
    incompleteNotice,
  };
}

export function mapDraftToSavedAddress(
  draft: OnlineOrderDraftPayload
): SavedCustomerAddress | null {
  return extractDraftDeliveryAddress(draft).savedAddress;
}

/** Campos parciais prontos para o formulário de endereço (só chaves preenchidas). */
export function buildDraftAddressSeed(
  partial: DraftDeliveryAddressPartialFields
): Omit<DraftDeliveryAddressPartialFields, 'reference'> {
  const { reference, ...seed } = partial;
  if (seed.cep) seed.cep = formatCep(seed.cep);
  if (!seed.complement && reference) seed.complement = `Ref.: ${reference}`;
  return seed;
}

/** O endereço do rascunho prevalece sobre o cadastro até o cliente escolher ou salvar outro. */
export function shouldApplyLookupAddress({
  source,
  draftAddressLocked,
  hasSavedAddresses,
}: {
  source: 'local_profile' | 'server_lookup';
  draftAddressLocked: boolean;
  hasSavedAddresses: boolean;
}): boolean {
  if (draftAddressLocked) return false;
  return source === 'server_lookup' || !hasSavedAddresses;
}

/** Com o endereço travado, mantém o cartão do rascunho na lista para a seleção continuar válida. */
export function mergeLookupAddresses(
  current: SavedCustomerAddress[],
  lookup: SavedCustomerAddress[],
  draftAddressLocked: boolean
): SavedCustomerAddress[] {
  if (!draftAddressLocked) return lookup;
  const draftAddresses = current.filter(
    (addr) => addr.id.startsWith('draft-') && !lookup.some((found) => found.id === addr.id)
  );
  return [...draftAddresses, ...lookup];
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
