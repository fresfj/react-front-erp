import type {
  PublicStorefront,
  OnlinePayOnDeliveryMethod,
} from 'src/api/firestore/online-orders';

import { PAYMENT_METHOD_BRANDS } from 'src/components/payment-method-icon';

// ----------------------------------------------------------------------

/** Largura máxima padronizada para todas as páginas públicas do catálogo (Home, Checkout, Meus Pedidos). */
export const PUBLIC_STORE_MAX_WIDTH = 960;

export type BannerDesktopHeight = 'compact' | 'medium' | 'fullscreen';

export function getBannerDesktopAspectRatio(height?: BannerDesktopHeight): string {
  if (height === 'compact') return '4 / 1';
  if (height === 'fullscreen') return '16 / 9';
  return '16 / 7';
}

export const CLOSED_REASON_KEY: Record<string, string> = {
  plan: 'publicStore.closed.plan',
  disabled: 'publicStore.closed.disabled',
  outside_hours: 'publicStore.closed.outsideHours',
  no_open_cash: 'publicStore.closed.noOpenCash',
};

export const PAYMENT_METHOD_CONFIG: Record<
  OnlinePayOnDeliveryMethod,
  { label: string; icon: string; imageSrc?: string; color: string; desc: string; brandLogos?: string[] }
> = {
  pix: {
    label: PAYMENT_METHOD_BRANDS.pix.onlineLabel,
    icon: PAYMENT_METHOD_BRANDS.pix.icon,
    color: PAYMENT_METHOD_BRANDS.pix.color,
    desc: PAYMENT_METHOD_BRANDS.pix.onlineDescription,
  },
  credit_card: {
    label: PAYMENT_METHOD_BRANDS.credit_card.onlineLabel,
    icon: PAYMENT_METHOD_BRANDS.credit_card.icon,
    color: PAYMENT_METHOD_BRANDS.credit_card.color,
    desc: PAYMENT_METHOD_BRANDS.credit_card.onlineDescription,
    brandLogos: PAYMENT_METHOD_BRANDS.credit_card.brandLogos,
  },
  debit_card: {
    label: PAYMENT_METHOD_BRANDS.debit_card.onlineLabel,
    icon: PAYMENT_METHOD_BRANDS.debit_card.icon,
    color: PAYMENT_METHOD_BRANDS.debit_card.color,
    desc: PAYMENT_METHOD_BRANDS.debit_card.onlineDescription,
    brandLogos: PAYMENT_METHOD_BRANDS.debit_card.brandLogos,
  },
  cash: {
    label: PAYMENT_METHOD_BRANDS.cash.onlineLabel,
    icon: PAYMENT_METHOD_BRANDS.cash.icon,
    imageSrc: PAYMENT_METHOD_BRANDS.cash.imageSrc,
    color: PAYMENT_METHOD_BRANDS.cash.color,
    desc: PAYMENT_METHOD_BRANDS.cash.onlineDescription,
  },
};

export function getStoreOpenStatus(store: PublicStorefront | null): {
  isOpen: boolean;
  text: string;
} {
  if (!store || !store.isOpen) {
    return { isOpen: false, text: 'Fechado no momento' };
  }
  return { isOpen: true, text: 'Aberto agora' };
}

/** Estilo padronizado de carrossel horizontal com scroll invisível (Online, Mesa e Checkout). */
export const HIDDEN_SCROLLBAR_X_SX = {
  display: 'flex',
  overflowX: 'auto',
  scrollbarWidth: 'none',
  msOverflowStyle: 'none',
  WebkitOverflowScrolling: 'touch',
  scrollSnapType: 'x proximity',
  '&::-webkit-scrollbar': {
    display: 'none',
  },
} as const;

export function saveStorefrontScrollPosition(pathKey: string): void {
  if (!pathKey || typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`onlineStore:scrollY:${pathKey}`, String(window.scrollY || 0));
  } catch {
    // ignore storage errors
  }
}

export function isPublicStorefrontNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: string }).code || '');
  const message = String((error as { message?: string }).message || '');
  return (
    code.includes('not-found') ||
    message.includes('not-found') ||
    message.toLowerCase().includes('store not found')
  );
}

export function consumeStorefrontScrollPosition(pathKey: string): number | null {
  if (!pathKey || typeof window === 'undefined') return null;
  try {
    const key = `onlineStore:scrollY:${pathKey}`;
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    window.sessionStorage.removeItem(key);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}
