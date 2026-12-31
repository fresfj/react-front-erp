import { describe, expect, it } from 'vitest';

import { pickFifoBatch } from './pos-fifo';

describe('pickFifoBatch', () => {
  it('picks the oldest active batch with stock', () => {
    const picked = pickFifoBatch(
      [
        { id: 'b2', productId: 'p1', remainingQty: 2, active: true, createdAt: '2026-02-01' },
        { id: 'b1', productId: 'p1', remainingQty: 1, active: true, createdAt: '2026-01-01' },
        { id: 'b3', productId: 'p1', remainingQty: 0, active: true, createdAt: '2026-01-02' },
      ],
      'p1'
    );
    expect(picked?.id).toBe('b1');
  });

  it('returns null when all batches for product are exhausted', () => {
    const picked = pickFifoBatch(
      [
        { id: 'b1', productId: 'p1', remainingQty: 0, active: true, createdAt: '2026-01-01' },
        { id: 'b2', productId: 'p1', remainingQty: 0, active: true, createdAt: '2026-02-01' },
      ],
      'p1'
    );
    expect(picked).toBeNull();
  });

  it('returns null when no batches exist for the product', () => {
    const picked = pickFifoBatch(
      [{ id: 'b1', productId: 'p2', remainingQty: 5, active: true, createdAt: '2026-01-01' }],
      'p1'
    );
    expect(picked).toBeNull();
  });

  it('ignores inactive batches', () => {
    const picked = pickFifoBatch(
      [
        { id: 'b1', productId: 'p1', remainingQty: 3, active: false, createdAt: '2026-01-01' },
        { id: 'b2', productId: 'p1', remainingQty: 1, active: true, createdAt: '2026-02-01' },
      ],
      'p1'
    );
    expect(picked?.id).toBe('b2');
  });
});
