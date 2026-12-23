import { it, expect, describe } from 'vitest';

import {
  detectWalletPlatform,
  calculateClientRewardDiscount,
} from '../wallet-platform';

// ----------------------------------------------------------------------

describe('detectWalletPlatform', () => {
  it('detects iPhone Safari as ios', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
    expect(detectWalletPlatform(ua)).toBe('ios');
  });

  it('detects iPad and iPod as ios', () => {
    const iPadUa =
      'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
    const iPodUa =
      'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15';
    expect(detectWalletPlatform(iPadUa)).toBe('ios');
    expect(detectWalletPlatform(iPodUa)).toBe('ios');
  });

  it('detects iPadOS desktop-class Safari (Macintosh + touch) as ios when maxTouchPoints > 1', () => {
    const macSafariUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
    expect(detectWalletPlatform(macSafariUa, 5)).toBe('ios');
    expect(detectWalletPlatform(macSafariUa, 0)).toBe('desktop');
  });

  it('detects Android Chrome and Samsung Internet as android', () => {
    const androidChrome =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
    const samsungBrowser =
      'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36';
    expect(detectWalletPlatform(androidChrome)).toBe('android');
    expect(detectWalletPlatform(samsungBrowser)).toBe('android');
  });

  it('falls back to desktop for Windows, macOS, Linux, and empty user agents', () => {
    const winChrome =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    expect(detectWalletPlatform(winChrome)).toBe('desktop');
    expect(detectWalletPlatform('')).toBe('desktop');
  });
});

describe('calculateClientRewardDiscount', () => {
  it('returns zero when loyalty config is missing or disabled', () => {
    expect(calculateClientRewardDiscount(null, 50)).toEqual({
      discountAmount: 0,
      label: '',
    });
    expect(
      calculateClientRewardDiscount(
        {
          enabled: false,
          stampsGoal: 10,
          reaisPerPoint: 10,
          rewardType: 'discount_fixed',
          rewardValue: 15,
        },
        50
      )
    ).toEqual({
      discountAmount: 0,
      label: '',
    });
  });

  it('calculates discount_fixed and caps at subtotal', () => {
    const config = {
      enabled: true,
      stampsGoal: 10,
      reaisPerPoint: 10,
      rewardType: 'discount_fixed' as const,
      rewardValue: 20,
      rewardDescription: 'R$ 20 OFF no açaí',
    };

    expect(calculateClientRewardDiscount(config, 45.5)).toEqual({
      discountAmount: 20,
      label: 'R$ 20 OFF no açaí',
    });

    expect(calculateClientRewardDiscount(config, 12.345)).toEqual({
      discountAmount: 12.35,
      label: 'R$ 20 OFF no açaí',
    });
  });

  it('calculates discount_percent with 2-decimal rounding and caps at 100%', () => {
    const config = {
      enabled: true,
      stampsGoal: 10,
      reaisPerPoint: 10,
      rewardType: 'discount_percent' as const,
      rewardValue: 15,
    };

    expect(calculateClientRewardDiscount(config, 33.33)).toEqual({
      discountAmount: 5,
      label: '15% de desconto',
    });

    const overHundred = {
      ...config,
      rewardValue: 150,
    };
    expect(calculateClientRewardDiscount(overHundred, 40)).toEqual({
      discountAmount: 40,
      label: '100% de desconto',
    });
  });

  it('returns zero discountAmount and descriptive label for free_product', () => {
    expect(
      calculateClientRewardDiscount(
        {
          enabled: true,
          stampsGoal: 10,
          reaisPerPoint: 10,
          rewardType: 'free_product',
          rewardDescription: 'Açaí 300ml grátis',
        },
        60
      )
    ).toEqual({
      discountAmount: 0,
      label: 'Açaí 300ml grátis',
    });

    expect(
      calculateClientRewardDiscount(
        {
          enabled: true,
          stampsGoal: 10,
          reaisPerPoint: 10,
          rewardType: 'free_product',
        },
        60
      )
    ).toEqual({
      discountAmount: 0,
      label: 'Produto grátis (Fidelidade)',
    });
  });
});
