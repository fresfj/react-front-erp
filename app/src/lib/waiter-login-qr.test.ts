import { describe, expect, it } from 'vitest';

import { parseWaiterLoginQrPayload, shouldAcceptWaiterLoginQrScan } from './waiter-login-qr';

describe('parseWaiterLoginQrPayload', () => {
  it('accepts a well formed badge', () => {
    expect(parseWaiterLoginQrPayload('W1.loja-1.UidABC.1.abcDEF_-')).toEqual({
      enterpriseId: 'loja-1',
      uid: 'UidABC',
      version: 1,
    });
  });

  it('rejects product barcodes and broken versions', () => {
    expect(parseWaiterLoginQrPayload('7891234567890')).toBeNull();
    expect(parseWaiterLoginQrPayload('W1.loja-1.UidABC.0.abc')).toBeNull();
    expect(parseWaiterLoginQrPayload('W1.loja-1.UidABC.01.abc')).toBeNull();
  });
});

describe('shouldAcceptWaiterLoginQrScan', () => {
  const badgeA = 'W1.loja-1.UidABC.1.abcDEF_-';
  const badgeB = 'W1.loja-1.UidXYZ.1.xyzDEF_-';
  const idle = { lastPayload: null, present: false };

  it('accepts the first payload in frame', () => {
    const first = shouldAcceptWaiterLoginQrScan(idle, badgeA);
    expect(first.accept).toBe(true);
    expect(first.next).toEqual({ lastPayload: badgeA, present: true });
  });

  it('rejects the same in-frame payload after a failed exchange', () => {
    const first = shouldAcceptWaiterLoginQrScan(idle, badgeA);
    const again = shouldAcceptWaiterLoginQrScan(first.next, badgeA);
    expect(again.accept).toBe(false);
    expect(again.next.present).toBe(true);
    expect(again.next.lastPayload).toBe(badgeA);
  });

  it('does not re-accept the same in-frame badge after 1500ms', () => {
    const first = shouldAcceptWaiterLoginQrScan(idle, badgeA);
    const later = shouldAcceptWaiterLoginQrScan(
      { lastPayload: first.next.lastPayload, present: true },
      badgeA
    );
    expect(later.accept).toBe(false);
  });

  it('accepts the same payload after it leaves the lens', () => {
    const first = shouldAcceptWaiterLoginQrScan(idle, badgeA);
    const absent = { lastPayload: first.next.lastPayload, present: false };
    const again = shouldAcceptWaiterLoginQrScan(absent, badgeA);
    expect(again.accept).toBe(true);
    expect(again.next).toEqual({ lastPayload: badgeA, present: true });
  });

  it('accepts a different payload immediately while the failed badge is still in frame', () => {
    const first = shouldAcceptWaiterLoginQrScan(idle, badgeA);
    const other = shouldAcceptWaiterLoginQrScan(first.next, badgeB);
    expect(other.accept).toBe(true);
    expect(other.next).toEqual({ lastPayload: badgeB, present: true });
  });
});