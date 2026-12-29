import { it, expect, describe } from 'vitest';

import { summarizeSessionSales, saleBelongsToOpenSession } from './pos-session-sales';

const session = { id: 'cash-1', openedAt: '2026-12-29T10:00:00.000Z' };

describe('saleBelongsToOpenSession', () => {
  it('includes completed sale with matching cashSessionId', () => {
    expect(
      saleBelongsToOpenSession(
        { status: 'completed', cashSessionId: 'cash-1', createdAt: '2026-12-29T11:00:00.000Z' },
        session
      )
    ).toBe(true);
  });

  it('includes completed sale without cashSessionId created after open', () => {
    expect(
      saleBelongsToOpenSession(
        { status: 'completed', createdAt: '2026-12-29T11:00:00.000Z' },
        session
      )
    ).toBe(true);
  });

  it('excludes cancelled sales', () => {
    expect(
      saleBelongsToOpenSession(
        { status: 'cancelled', cashSessionId: 'cash-1', createdAt: '2026-12-29T11:00:00.000Z' },
        session
      )
    ).toBe(false);
  });
});

describe('summarizeSessionSales', () => {
  it('counts pos, online and table completed sales and sums totals', () => {
    const summary = summarizeSessionSales(
      [
        {
          status: 'completed',
          cashSessionId: 'cash-1',
          createdAt: '2026-12-29T11:00:00.000Z',
          total: 10,
          channel: 'pos',
        },
        {
          status: 'completed',
          cashSessionId: 'cash-1',
          createdAt: '2026-12-29T11:05:00.000Z',
          total: 20,
          channel: 'online',
        },
        {
          status: 'completed',
          cashSessionId: 'cash-1',
          createdAt: '2026-12-29T11:10:00.000Z',
          total: 5,
          channel: 'table',
        },
        {
          status: 'cancelled',
          cashSessionId: 'cash-1',
          createdAt: '2026-12-29T11:15:00.000Z',
          total: 99,
          channel: 'pos',
        },
        {
          status: 'completed',
          cashSessionId: 'cash-other',
          createdAt: '2026-12-29T11:20:00.000Z',
          total: 50,
          channel: 'pos',
        },
      ],
      session
    );

    expect(summary).toEqual({ count: 3, total: 35 });
  });

  it('returns zeros when session is null', () => {
    expect(summarizeSessionSales([], null)).toEqual({ count: 0, total: 0 });
  });
});
