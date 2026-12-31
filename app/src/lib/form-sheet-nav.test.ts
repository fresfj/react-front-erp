import { describe, expect, it, vi } from 'vitest';

import {
  canClosePreBill,
  canSendKitchenOrder,
  dismissFormSheet,
  hasSheetParams,
  resolveLiveTableSession,
} from './form-sheet-nav';

describe('dismissFormSheet', () => {
  it('goes back when the stack can go back', () => {
    const nav = {
      back: vi.fn(),
      canGoBack: () => true,
      replace: vi.fn(),
    };
    dismissFormSheet(nav, 't1');
    expect(nav.back).toHaveBeenCalledTimes(1);
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('falls back to the table route when there is no history', () => {
    const nav = {
      back: vi.fn(),
      canGoBack: () => false,
      replace: vi.fn(),
    };
    dismissFormSheet(nav, 't1');
    expect(nav.back).not.toHaveBeenCalled();
    expect(nav.replace).toHaveBeenCalledWith({
      params: { tableId: 't1' },
      pathname: '/(app)/table/[tableId]',
    });
  });

  it('falls back to tables when tableId is missing and there is no history', () => {
    const nav = {
      back: vi.fn(),
      canGoBack: () => false,
      replace: vi.fn(),
    };
    dismissFormSheet(nav, '');
    expect(nav.replace).toHaveBeenCalledWith('/(app)');
  });
});

describe('canSendKitchenOrder', () => {
  it('refuses send when sessionId is missing', () => {
    expect(canSendKitchenOrder({ sessionId: '', sessionResolved: true })).toBe(false);
  });

  it('refuses send until the sessionId resolves to a live session', () => {
    expect(canSendKitchenOrder({ sessionId: 's1', sessionResolved: false })).toBe(false);
  });

  it('allows send when sessionId resolved to a live session', () => {
    expect(canSendKitchenOrder({ sessionId: 's1', sessionResolved: true })).toBe(true);
  });

  it('refuses send until the table is loaded', () => {
    expect(
      canSendKitchenOrder({ sessionId: 's1', sessionResolved: true, tableLoaded: false })
    ).toBe(false);
  });
});

describe('hasSheetParams', () => {
  it('requires tableId', () => {
    expect(hasSheetParams({ tableId: '' })).toBe(false);
    expect(hasSheetParams({ tableId: 't1' })).toBe(true);
  });

  it('requires productId when asked', () => {
    expect(hasSheetParams({ productId: '', tableId: 't1' }, ['productId'])).toBe(false);
    expect(hasSheetParams({ productId: 'p1', tableId: 't1' }, ['productId'])).toBe(true);
  });
});

describe('resolveLiveTableSession', () => {
  const sessions = [
    { id: 'sA', tableId: 't1' },
    { id: 'sB', tableId: 't2' },
  ];

  it('resolves a session only when it belongs to the table', () => {
    expect(resolveLiveTableSession(sessions, 't1', 'sA')).toEqual({ id: 'sA', tableId: 't1' });
    expect(resolveLiveTableSession(sessions, 't1', 'sB')).toBeNull();
  });
});

describe('canClosePreBill', () => {
  it('refuses close while orders are still loading', () => {
    expect(
      canClosePreBill({
        tableLoaded: true,
        sessionResolved: true,
        ordersLoaded: false,
        ordersError: false,
        productsLoaded: true,
        productsError: false,
      })
    ).toBe(false);
  });

  it('refuses close when orders failed to load', () => {
    expect(
      canClosePreBill({
        tableLoaded: true,
        sessionResolved: true,
        ordersLoaded: true,
        ordersError: true,
        productsLoaded: true,
        productsError: false,
      })
    ).toBe(false);
  });

  it('refuses close until a live products fetch succeeds', () => {
    expect(
      canClosePreBill({
        tableLoaded: true,
        sessionResolved: true,
        ordersLoaded: true,
        ordersError: false,
        productsLoaded: false,
        productsError: false,
      })
    ).toBe(false);
  });

  it('refuses close when the live products fetch failed', () => {
    expect(
      canClosePreBill({
        tableLoaded: true,
        sessionResolved: true,
        ordersLoaded: true,
        ordersError: false,
        productsLoaded: false,
        productsError: true,
      })
    ).toBe(false);
  });

  it('allows close only after orders and live products loaded successfully', () => {
    expect(
      canClosePreBill({
        tableLoaded: true,
        sessionResolved: true,
        ordersLoaded: true,
        ordersError: false,
        productsLoaded: true,
        productsError: false,
      })
    ).toBe(true);
  });
});
