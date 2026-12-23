import type { OnlineStoreLoyaltyConfig } from 'src/api/firestore/platform';

// ----------------------------------------------------------------------

export type WalletPlatform = 'ios' | 'android' | 'desktop';

function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/**
 * Detects whether the customer is on iOS/iPadOS, Android (including Samsung Internet), or Desktop.
 */
export function detectWalletPlatform(userAgent: string, maxTouchPoints = 0): WalletPlatform {
  const ua = String(userAgent || '');
  if (!ua) return 'desktop';

  if (/iPhone|iPad|iPod/i.test(ua)) {
    return 'ios';
  }

  // iPadOS 13+ Safari identifies as Macintosh with touch points > 1
  if (/Macintosh/i.test(ua) && Number(maxTouchPoints) > 1) {
    return 'ios';
  }

  if (/Android|SamsungBrowser/i.test(ua)) {
    return 'android';
  }

  return 'desktop';
}

/**
 * Client-side preview of the loyalty reward discount applied at checkout.
 * Mirrors `computeLoyaltyRewardDiscount` in `functions/wallet/loyalty-ledger.js`.
 */
export function calculateClientRewardDiscount(
  loyalty: OnlineStoreLoyaltyConfig | null | undefined,
  subtotal: number
): { discountAmount: number; label: string } {
  if (!loyalty || !loyalty.enabled) {
    return { discountAmount: 0, label: '' };
  }

  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const rewardValue = Math.max(0, Number(loyalty.rewardValue) || 0);
  const description = String(loyalty.rewardDescription || '').trim();

  if (loyalty.rewardType === 'discount_fixed') {
    const discountAmount = roundMoney(Math.min(safeSubtotal, rewardValue));
    return {
      discountAmount,
      label: description || `Desconto de R$ ${rewardValue.toFixed(2).replace('.', ',')}`,
    };
  }

  if (loyalty.rewardType === 'discount_percent') {
    const pct = Math.min(100, rewardValue);
    const discountAmount = roundMoney(Math.min(safeSubtotal, (safeSubtotal * pct) / 100));
    return {
      discountAmount,
      label: description || `${pct}% de desconto`,
    };
  }

  if (loyalty.rewardType === 'free_product') {
    return {
      discountAmount: 0,
      label: description || 'Produto grátis (Fidelidade)',
    };
  }

  return {
    discountAmount: 0,
    label: description || 'Recompensa fidelidade',
  };
}
