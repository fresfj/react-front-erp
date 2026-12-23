import { vi, it, expect, describe, afterEach, beforeEach } from 'vitest';

import {
  trackMenuView,
  trackAddToCart,
  trackProductView,
  trackCheckoutStart,
  flushStorefrontTelemetry,
  setStorefrontTelemetrySender,
  resetStorefrontTelemetryForTests,
} from '../public-telemetry';

describe('public-telemetry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetStorefrontTelemetryForTests();
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.clear();
    }
  });

  afterEach(() => {
    resetStorefrontTelemetryForTests();
    vi.useRealTimers();
  });

  it('batches events and flushes after debounce delay', () => {
    const sent = vi.fn().mockResolvedValue({ ok: true });
    setStorefrontTelemetrySender(sent);

    trackMenuView('acai-central');
    trackProductView('acai-central', 'prod-1');
    trackAddToCart('acai-central', 'prod-1', 2);
    trackCheckoutStart('acai-central');

    expect(sent).not.toHaveBeenCalled();

    vi.advanceTimersByTime(3000);

    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith('acai-central', [
      { type: 'menu_view', isNewSession: true },
      { type: 'product_view', productId: 'prod-1' },
      { type: 'add_to_cart', productId: 'prod-1', qty: 2 },
      { type: 'checkout_start' },
    ]);
  });

  it('marks isNewSession only on the first menu_view per slug per day', () => {
    const sent = vi.fn().mockResolvedValue({ ok: true });
    setStorefrontTelemetrySender(sent);

    trackMenuView('loja-a');
    trackMenuView('loja-a');
    flushStorefrontTelemetry('loja-a');

    expect(sent).toHaveBeenCalledWith('loja-a', [
      { type: 'menu_view', isNewSession: true },
      { type: 'menu_view', isNewSession: false },
    ]);
  });

  it('flushes immediately when queue reaches 10 events', () => {
    const sent = vi.fn().mockResolvedValue({ ok: true });
    setStorefrontTelemetrySender(sent);

    for (let i = 0; i < 10; i += 1) {
      trackProductView('loja-fast', `p-${i}`);
    }

    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][1]).toHaveLength(10);
  });

  it('swallows sender rejections silently without throwing', () => {
    const sent = vi.fn().mockRejectedValue(new Error('offline'));
    setStorefrontTelemetrySender(sent);

    expect(() => {
      trackCheckoutStart('loja-offline');
      flushStorefrontTelemetry();
    }).not.toThrow();

    expect(sent).toHaveBeenCalledTimes(1);
  });
});
