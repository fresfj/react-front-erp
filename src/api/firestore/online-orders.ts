import type { Unsubscribe } from 'firebase/firestore';
import type { DeliveryAreaConfig } from 'src/sections/online-store/delivery-area-domain';
import type { KitchenStationOrderProgress } from 'src/sections/pos/kitchen/kitchen-station-domain';
import type {
  ComplementGroup,
  SelectedProductComplement,
} from 'src/sections/inventory/product/complement-rules';

import { httpsCallable } from 'firebase/functions';
import {
  doc,
  query,
  getDocs,
  orderBy,
  updateDoc,
  onSnapshot,
} from 'firebase/firestore';

import { FUNCTIONS } from 'src/lib/firebase';

import {
  getPublicCustomerAuth,
  getPublicCustomerFunctions,
} from 'src/sections/public-store/public-customer-phone-auth';

import { enterpriseCollection } from './paths';

import type {
  OnlineStoreConfig,
  LoyaltyRewardType,
  OnlineStoreLoyaltyConfig,
  OnlinePayOnDeliveryMethod,
} from './platform';

// ----------------------------------------------------------------------

export type {
  ComplementGroup,
  OnlineStoreConfig,
  LoyaltyRewardType,
  OnlineStoreLoyaltyConfig,
  SelectedProductComplement,
  OnlinePayOnDeliveryMethod,
};

export type PublicStorefrontComplementGroup = Omit<ComplementGroup, 'createdAt' | 'updatedAt'>;

export type OnlineOrderStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

export type OnlineOrderFulfillmentStatus =
  | 'pending'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'rejected'
  | 'cancelled';

export type OnlineOrderItem = {
  productId: string;
  productName: string;
  productSku: string;
  unit: string;
  qty: number;
  baseUnitPrice?: number;
  unitPrice: number;
  lineTotal: number;
  complements?: SelectedProductComplement[];
  notes?: string;
};

export type OnlineOrderPaymentChannel = 'online' | 'on_delivery';
export type OnlineOrderPaymentStatus = 'awaiting_confirmation' | 'confirmed' | 'pay_on_delivery';

export type OnlineOrderDeliveryType = 'pickup' | 'delivery' | 'table';
export type OnlineOrderSource =
  | 'online_catalog'
  | 'table_qr'
  | 'waiter'
  | 'whatsapp'
  | 'mcp_agent';

export type OrderUtmAttribution = {
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
  term?: string;
  referrer?: string;
};

export type OnlineOrder = {
  id: string;
  code: string;
  status: OnlineOrderStatus;
  fulfillmentStatus: OnlineOrderFulfillmentStatus;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  customerAddressFields?: PlaceOnlineOrderInput['customerAddressFields'];
  deliveryType: OnlineOrderDeliveryType;
  deliveryFee: number;
  paymentMethod: OnlinePayOnDeliveryMethod;
  paymentChannel: OnlineOrderPaymentChannel;
  paymentStatus: OnlineOrderPaymentStatus;
  pixConfirmedAt?: string;
  orderSource?: OnlineOrderSource;
  requestedByType?: 'customer' | 'waiter';
  tableId?: string;
  tableNumber?: string;
  tableSessionId?: string;
  waiterUid?: string;
  waiterName?: string;
  items: OnlineOrderItem[];
  subtotal: number;
  total: number;
  notes?: string;
  internalNotes?: string;
  cashSessionId?: string;
  saleId?: string;
  acceptedByUid?: string;
  rejectedReason?: string;
  acceptedAt?: string;
  preparingAt?: string;
  readyAt?: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  rejectedAt?: string;
  scheduledFor?: string;
  kitchenStationProgress?: Record<string, KitchenStationOrderProgress>;
  utm?: OrderUtmAttribution;
  couponCode?: string;
  couponDiscount?: number;
  createdAt: string;
  updatedAt: string;
};

export type PublicStorefrontProduct = {
  id: string;
  name: string;
  category?: string;
  description?: string;
  salePrice: number;
  originalPrice?: number;
  promoActive?: boolean;
  discountType?: 'percent' | 'fixed';
  discountValue?: number;
  servingTemperature?: 'none' | 'cold' | 'hot';
  isCombo?: boolean;
  comboItems?: Array<{ productId: string; productName: string; qty: number }>;
  servesCount?: number;
  featured?: boolean;
  imageUrl?: string;
};

export type PublicStorefront = {
  storeName: string;
  description?: string;
  logoUrl?: string;
  bannerUrl?: string;
  bannerFit?: 'cover' | 'contain';
  bannerDesktopHeight?: 'compact' | 'medium' | 'fullscreen';
  bannerPositionX?: number;
  bannerPositionY?: number;
  logoFit?: 'cover' | 'contain';
  minOrderAmount?: number;
  isOpen: boolean;
  closedReason?: 'plan' | 'disabled' | 'outside_hours' | 'no_open_cash';
  openingHours?: Array<{ day: number; open: string; close: string; closed?: boolean }>;
  estimatedMinutes: number;
  deliveryFee: number;
  deliveryArea?: DeliveryAreaConfig;
  loyalty?: OnlineStoreLoyaltyConfig;
  acceptDelivery: boolean;
  acceptPickup: boolean;
  acceptTableOrders?: boolean;
  paymentMethodsOnDelivery: OnlinePayOnDeliveryMethod[];
  acceptOnlinePix?: boolean;
  pixKey?: string;
  pixMerchantName?: string;
  pixMerchantCity?: string;
  whatsapp?: string;
  instagramUrl?: string;
  googleReviewUrl?: string;
  address?: {
    street?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
    zipCode?: string;
  };
  products: PublicStorefrontProduct[];
  categoryOrder?: string[];
  complementGroups?: PublicStorefrontComplementGroup[];
};

export type PlaceOnlineOrderInput = {
  slug: string;
  items: Array<{
    productId: string;
    qty: number;
    unitPrice: number;
    complements?: Array<{ groupId: string; optionId: string; qty: number }>;
    notes?: string;
  }>;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  customerAddressFields?: {
    cep?: string;
    street?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
    lat?: number;
    lng?: number;
  };
  deliveryType: OnlineOrderDeliveryType;
  tableCode?: string;
  paymentMethod: OnlinePayOnDeliveryMethod;
  paymentChannel?: OnlineOrderPaymentChannel;
  notes?: string;
  scheduledFor?: string;
  origin?: string;
  utm?: OrderUtmAttribution;
  /** Rascunho do agente IA que originou a sacola; o servidor impede confirmá-lo duas vezes. */
  draftId?: string;
  /** Resgata 1 recompensa de fidelidade disponível do cliente autenticado. */
  redeemLoyaltyReward?: boolean;
};

/** Retorno de `getOnlineOrderDraft`: campos não preenchidos pelo agente chegam como `null`. */
export type OnlineOrderDraftPayload = {
  draftId: string;
  slug: string;
  deliveryType: 'pickup' | 'delivery';
  paymentMethod?: OnlinePayOnDeliveryMethod | null;
  customerName?: string | null;
  customerPhone?: string | null;
  customerAddress?: string | null;
  customerAddressFields?: PlaceOnlineOrderInput['customerAddressFields'] | null;
  notes?: string | null;
  items: Array<{
    productId: string;
    name: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
    notes?: string;
    complements?: SelectedProductComplement[];
  }>;
  warnings: string[];
  subtotal: number;
  deliveryFee: number;
  total: number;
};

export type PublicCustomerLookupResult = {
  found: boolean;
  customer?: {
    name: string;
    phone: string;
    cep: string;
    street: string;
    number: string;
    complement: string;
    neighborhood: string;
    city: string;
    state: string;
  };
};

export type PublicOrderTracking = {
  id: string;
  code: string;
  status: OnlineOrderStatus;
  fulfillmentStatus: OnlineOrderFulfillmentStatus;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  deliveryType: 'pickup' | 'delivery';
  deliveryFee: number;
  paymentMethod: OnlinePayOnDeliveryMethod;
  paymentChannel?: OnlineOrderPaymentChannel;
  paymentStatus?: OnlineOrderPaymentStatus;
  pixKey?: string;
  pixMerchantName?: string;
  pixMerchantCity?: string;
  items: OnlineOrderItem[];
  subtotal: number;
  total: number;
  notes?: string;
  rejectedReason?: string;
  scheduledFor?: string;
  createdAt: string;
  updatedAt: string;
  storeName?: string;
  whatsapp?: string;
  googleReviewUrl?: string;
};

function optStr(val: unknown): string | undefined {
  if (val == null || val === '') return undefined;
  return String(val);
}

export function mapOrderUtm(raw: unknown): OrderUtmAttribution | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const source = optStr(rec.source);
  const medium = optStr(rec.medium);
  const campaign = optStr(rec.campaign);
  const content = optStr(rec.content);
  const term = optStr(rec.term);
  const referrer = optStr(rec.referrer);
  if (!source && !medium && !campaign && !content && !term && !referrer) return undefined;
  return {
    ...(source ? { source } : {}),
    ...(medium ? { medium } : {}),
    ...(campaign ? { campaign } : {}),
    ...(content ? { content } : {}),
    ...(term ? { term } : {}),
    ...(referrer ? { referrer } : {}),
  };
}

function mapOnlineOrderItem(raw: Record<string, unknown>): OnlineOrderItem {
  const rawComplements = Array.isArray(raw.complements) ? raw.complements : [];
  const complements: SelectedProductComplement[] = rawComplements
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      groupId: String(c.groupId ?? ''),
      groupName: String(c.groupName ?? ''),
      optionId: String(c.optionId ?? ''),
      optionName: String(c.optionName ?? ''),
      qty: Number(c.qty ?? 0),
      unitPrice: Number(c.unitPrice ?? 0),
    }))
    .filter((c) => c.qty > 0 && c.optionId !== '');

  const baseUnitPrice =
    typeof raw.baseUnitPrice === 'number' && Number.isFinite(raw.baseUnitPrice)
      ? raw.baseUnitPrice
      : undefined;

  return {
    productId: String(raw.productId ?? ''),
    productName: String(raw.productName ?? ''),
    productSku: String(raw.productSku ?? ''),
    unit: String(raw.unit ?? 'un'),
    qty: Number(raw.qty ?? 0),
    ...(baseUnitPrice !== undefined ? { baseUnitPrice } : {}),
    unitPrice: Number(raw.unitPrice ?? 0),
    lineTotal: Number(raw.lineTotal ?? 0),
    ...(complements.length > 0 ? { complements } : {}),
    notes: optStr(raw.notes),
  };
}

function mapCustomerAddressFields(
  raw: unknown
): OnlineOrder['customerAddressFields'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const fields = raw as Record<string, unknown>;
  const lat = Number(fields.lat);
  const lng = Number(fields.lng);
  return {
    cep: optStr(fields.cep),
    street: optStr(fields.street),
    number: optStr(fields.number),
    complement: optStr(fields.complement),
    neighborhood: optStr(fields.neighborhood),
    city: optStr(fields.city),
    state: optStr(fields.state),
    ...(Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {}),
  };
}

function mapStatus(raw: unknown): OnlineOrderStatus {
  if (raw === 'accepted' || raw === 'rejected' || raw === 'cancelled') return raw;
  return 'pending';
}

function mapPaymentMethod(raw: unknown): OnlinePayOnDeliveryMethod {
  if (raw === 'pix' || raw === 'debit_card' || raw === 'credit_card') return raw;
  return 'cash';
}

function mapFulfillmentStatus(
  raw: unknown,
  fallback: OnlineOrderStatus
): OnlineOrderFulfillmentStatus {
  if (
    raw === 'pending' ||
    raw === 'accepted' ||
    raw === 'preparing' ||
    raw === 'ready' ||
    raw === 'out_for_delivery' ||
    raw === 'delivered' ||
    raw === 'rejected' ||
    raw === 'cancelled'
  ) {
    return raw;
  }
  return fallback;
}

export function mapOnlineOrder(id: string, data: Record<string, unknown>): OnlineOrder {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const status = mapStatus(data.status);
  const paymentMethod = mapPaymentMethod(data.paymentMethod);
  const paymentChannel: OnlineOrderPaymentChannel =
    data.paymentChannel === 'online' ? 'online' : 'on_delivery';
  const paymentStatus: OnlineOrderPaymentStatus =
    data.paymentStatus === 'awaiting_confirmation' || data.paymentStatus === 'confirmed'
      ? data.paymentStatus
      : paymentChannel === 'online'
        ? status === 'accepted'
          ? 'confirmed'
          : 'awaiting_confirmation'
        : 'pay_on_delivery';

  return {
    id,
    code: String(data.code ?? ''),
    status,
    fulfillmentStatus: mapFulfillmentStatus(data.fulfillmentStatus, status),
    customerId: optStr(data.customerId),
    customerName: String(data.customerName ?? ''),
    customerPhone: String(data.customerPhone || data.customerPhoneDigits || ''),
    customerAddress: optStr(data.customerAddress),
    customerAddressFields: mapCustomerAddressFields(data.customerAddressFields),
    deliveryType:
      data.deliveryType === 'delivery'
        ? 'delivery'
        : data.deliveryType === 'table'
          ? 'table'
          : 'pickup',
    deliveryFee: Number(data.deliveryFee ?? 0),
    paymentMethod,
    paymentChannel,
    paymentStatus,
    pixConfirmedAt: optStr(data.pixConfirmedAt),
    orderSource:
      data.orderSource === 'table_qr' ||
      data.orderSource === 'waiter' ||
      data.orderSource === 'whatsapp' ||
      data.orderSource === 'mcp_agent'
        ? data.orderSource
        : 'online_catalog',
    requestedByType: data.requestedByType === 'waiter' ? 'waiter' : 'customer',
    tableId: optStr(data.tableId),
    tableNumber: optStr(data.tableNumber),
    tableSessionId: optStr(data.tableSessionId),
    waiterUid: optStr(data.waiterUid),
    waiterName: optStr(data.waiterName),
    items: rawItems.map((i) => mapOnlineOrderItem(i as Record<string, unknown>)),
    subtotal: Number(data.subtotal ?? 0),
    total: Number(data.total ?? 0),
    notes: optStr(data.notes),
    internalNotes: optStr(data.internalNotes),
    cashSessionId: optStr(data.cashSessionId),
    saleId: optStr(data.saleId),
    acceptedByUid: optStr(data.acceptedByUid),
    rejectedReason: optStr(data.rejectedReason),
    acceptedAt: optStr(data.acceptedAt),
    preparingAt: optStr(data.preparingAt),
    readyAt: optStr(data.readyAt),
    dispatchedAt: optStr(data.dispatchedAt),
    deliveredAt: optStr(data.deliveredAt),
    rejectedAt: optStr(data.rejectedAt),
    scheduledFor: optStr(data.scheduledFor),
    kitchenStationProgress:
      data.kitchenStationProgress && typeof data.kitchenStationProgress === 'object'
        ? (data.kitchenStationProgress as Record<string, KitchenStationOrderProgress>)
        : undefined,
    utm: mapOrderUtm(data.utm),
    couponCode: optStr(data.couponCode),
    couponDiscount:
      typeof data.couponDiscount === 'number' && Number.isFinite(data.couponDiscount)
        ? Math.max(0, data.couponDiscount)
        : undefined,
    createdAt: String(data.createdAt ?? ''),
    updatedAt: String(data.updatedAt ?? ''),
  };
}

export async function listOnlineOrders(enterpriseId: string): Promise<OnlineOrder[]> {
  const col = enterpriseCollection(enterpriseId, 'onlineOrders');
  const snap = await getDocs(query(col, orderBy('createdAt', 'desc')));
  return snap.docs.map((d) => mapOnlineOrder(d.id, d.data() as Record<string, unknown>));
}

export function subscribeOnlineOrders(
  enterpriseId: string,
  cb: (rows: OnlineOrder[]) => void
): Unsubscribe {
  const col = enterpriseCollection(enterpriseId, 'onlineOrders');
  const q = query(col, orderBy('createdAt', 'desc'));
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => mapOnlineOrder(d.id, d.data() as Record<string, unknown>)));
  });
}

export async function updateOnlineOrderInternalNotes(
  enterpriseId: string,
  orderId: string,
  internalNotes: string
): Promise<void> {
  const ref = doc(enterpriseCollection(enterpriseId, 'onlineOrders'), orderId);
  await updateDoc(ref, {
    internalNotes: internalNotes.trim(),
    updatedAt: new Date().toISOString(),
  });
}

export async function updateOnlineOrderKitchenProgress(
  enterpriseId: string,
  orderId: string,
  kitchenStationProgress: Record<string, KitchenStationOrderProgress>
): Promise<void> {
  const ref = doc(enterpriseCollection(enterpriseId, 'onlineOrders'), orderId);
  await updateDoc(ref, {
    kitchenStationProgress,
    updatedAt: new Date().toISOString(),
  });
}

async function call<TReq extends object, TRes>(name: string, data: TReq): Promise<TRes> {
  const fn = httpsCallable<TReq, TRes>(FUNCTIONS, name);
  const result = await fn(data);
  return result.data;
}

export function getPublicStorefrontCf(slug: string): Promise<PublicStorefront> {
  return call<{ slug: string }, PublicStorefront>('getPublicStorefront', { slug });
}

export async function placeOnlineOrderCf(
  input: PlaceOnlineOrderInput
): Promise<{ orderId: string; code: string; claimToken?: string }> {
  const publicAuth = getPublicCustomerAuth();
  if (publicAuth) {
    await publicAuth.authStateReady();
  }
  const publicFunctions = publicAuth?.currentUser ? getPublicCustomerFunctions() : null;
  const fn = httpsCallable<
    PlaceOnlineOrderInput,
    { orderId: string; code: string; claimToken?: string }
  >(publicFunctions || FUNCTIONS, 'placeOnlineOrder');
  const result = await fn(input);
  return result.data;
}

/** `null` quando o rascunho não existe, expirou, é de outra loja ou já foi confirmado. */
export function getOnlineOrderDraftCf(
  slug: string,
  draftId: string
): Promise<OnlineOrderDraftPayload | null> {
  return call<
    { action: 'getOnlineOrderDraft'; slug: string; draftId: string },
    OnlineOrderDraftPayload | null
  >('erpActions', { action: 'getOnlineOrderDraft', slug, draftId });
}

export function acceptOnlineOrderCf(
  enterpriseId: string,
  orderId: string
): Promise<{ saleId: string }> {
  return call<{ enterpriseId: string; orderId: string }, { saleId: string }>('acceptOnlineOrder', {
    enterpriseId,
    orderId,
  });
}

export function rejectOnlineOrderCf(
  enterpriseId: string,
  orderId: string,
  reason?: string
): Promise<void> {
  return call<{ enterpriseId: string; orderId: string; reason?: string }, void>(
    'rejectOnlineOrder',
    { enterpriseId, orderId, reason }
  );
}

export function upsertOnlineStoreConfigCf(
  enterpriseId: string,
  config: OnlineStoreConfig
): Promise<void> {
  return call<{ enterpriseId: string; onlineStore: OnlineStoreConfig }, void>(
    'upsertOnlineStoreConfig',
    { enterpriseId, onlineStore: config }
  );
}

export function lookupPublicCustomerByPhoneCf(
  slug: string,
  phone: string
): Promise<PublicCustomerLookupResult> {
  return call<{ slug: string; phone: string }, PublicCustomerLookupResult>(
    'lookupPublicCustomerByPhone',
    { slug, phone }
  );
}

export function listPublicOrdersByPhoneCf(
  slug: string,
  phone: string,
  firstName?: string
): Promise<{ orders: PublicOrderTracking[]; matchedCustomerName?: string }> {
  return call<
    { slug: string; phone: string; firstName?: string },
    { orders: PublicOrderTracking[]; matchedCustomerName?: string }
  >('listPublicOrdersByPhone', { slug, phone, firstName });
}

export type PublicTableSessionOrder = {
  id: string;
  code: string;
  status: OnlineOrderStatus;
  fulfillmentStatus: OnlineOrderFulfillmentStatus;
  requestedByType: 'customer' | 'waiter';
  waiterName?: string;
  items: OnlineOrderItem[];
  subtotal: number;
  total: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
};

export type PublicTablePendingAlert = {
  id: string;
  type: TableAttentionType;
  createdAt: string;
};

export type PublicTableClaimableSession = {
  id: string;
  customerName: string;
  orderCount: number;
};

export type PublicTableSessionStatus = {
  table: {
    id: string;
    number: string;
    label?: string;
    area?: string;
    qrCodeSlug: string;
    status: string;
    acceptingOrders?: boolean;
    acceptTableOrders?: boolean;
    pendingAlert?: PublicTablePendingAlert | null;
  };
  session: {
    id: string;
    status: 'open' | 'closed';
    customerName?: string;
    customerPhone?: string;
    waiterName?: string;
    subtotal: number;
    total: number;
    openedAt: string;
  } | null;
  orders: PublicTableSessionOrder[];
  claimableSessions?: PublicTableClaimableSession[];
  claimToken?: string;
};

export function getPublicOrderStatusCf(
  slug: string,
  orderId: string
): Promise<{ order: PublicOrderTracking }> {
  return call<{ slug: string; orderId: string }, { order: PublicOrderTracking }>(
    'getPublicOrderStatus',
    { slug, orderId }
  );
}

export async function getPublicTableSessionStatusCf(
  slug: string,
  tableCode: string,
  customerPhone?: string,
  claimToken?: string
): Promise<PublicTableSessionStatus> {
  const res = await call<
    { slug: string; tableCode: string; customerPhone?: string; claimToken?: string },
    { tableStatus: PublicTableSessionStatus }
  >('getPublicOrderStatus', { slug, tableCode, customerPhone, claimToken });
  return res.tableStatus;
}

export async function claimTableSessionCf(input: {
  slug: string;
  tableCode: string;
  sessionId: string;
  customerName: string;
  customerPhone: string;
}): Promise<{ tableStatus: PublicTableSessionStatus; claimToken?: string }> {
  return call<
    {
      action: 'claimTableSession';
      slug: string;
      tableCode: string;
      sessionId: string;
      customerName: string;
      customerPhone: string;
    },
    { tableStatus: PublicTableSessionStatus; claimToken?: string }
  >('getPublicOrderStatus', { action: 'claimTableSession', ...input });
}

export type TableAttentionType =
  | 'waiter_call'
  | 'bill_payment_online'
  | 'bill_payment_table';

export type TableAttentionPayload = {
  slug: string;
  tableCode: string;
  attentionType: TableAttentionType;
  customerName?: string;
  customerPhone?: string;
  amount?: number;
  paymentMethod?: 'pix' | 'waiter_machine';
  splitMode?: 'full' | 'items' | 'people' | 'custom';
  includeServiceFee?: boolean;
};

export type TableAttentionResult = {
  id: string;
  type: TableAttentionType;
  tableId: string;
  tableNumber: string;
  tableArea?: string | null;
  sessionId?: string | null;
  waiterName?: string | null;
  customerName?: string | null;
  amount?: number | null;
  paymentMethod?: string | null;
  splitMode?: string | null;
  includeServiceFee?: boolean;
  createdAt: string;
};

export async function requestTableAttentionCf(
  input: TableAttentionPayload
): Promise<TableAttentionResult> {
  const res = await call<
    TableAttentionPayload & { action: 'requestTableAttention' },
    { alert: TableAttentionResult }
  >('getPublicOrderStatus', { action: 'requestTableAttention', ...input });
  return res.alert;
}

export function updateOnlineOrderStatusCf(
  enterpriseId: string,
  orderId: string,
  fulfillmentStatus: 'accepted' | 'preparing' | 'ready' | 'out_for_delivery' | 'delivered'
): Promise<{ fulfillmentStatus: OnlineOrderFulfillmentStatus }> {
  return call<
    {
      enterpriseId: string;
      orderId: string;
      fulfillmentStatus: 'accepted' | 'preparing' | 'ready' | 'out_for_delivery' | 'delivered';
    },
    { fulfillmentStatus: OnlineOrderFulfillmentStatus }
  >('updateOnlineOrderStatus', { enterpriseId, orderId, fulfillmentStatus });
}
