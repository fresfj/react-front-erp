import { beforeEach, describe, expect, it } from 'vitest';

import {
  clearAllTableDrafts,
  clearTableDraft,
  getTableDraft,
  prepareTableDraftForSession,
  setTableDraft,
  shouldClearDraftsOnEnterpriseChange,
} from './table-draft';

describe('table-draft', () => {
  beforeEach(() => {
    clearTableDraft('t1');
    clearTableDraft('t2');
  });

  it('isolates carts by tableId', () => {
    setTableDraft('t1', { notes: 'sem gelo' });
    expect(getTableDraft('t1').notes).toBe('sem gelo');
    expect(getTableDraft('t2').notes).toBe('');
  });

  it('keeps cart items on the matching table only', () => {
    setTableDraft('t1', {
      cart: [
        {
          key: 'p1',
          productId: 'p1',
          productName: 'Açaí',
          productSku: 'ACAI',
          unit: 'un',
          qty: 1,
          unitPrice: 12,
          lineTotal: 12,
        },
      ],
    });
    expect(getTableDraft('t1').cart).toHaveLength(1);
    expect(getTableDraft('t2').cart).toEqual([]);
  });

  it('keeps cart and notes when the same session is reopened', () => {
    setTableDraft('t1', {
      cart: [
        {
          key: 'p1',
          productId: 'p1',
          productName: 'Açaí',
          productSku: 'ACAI',
          unit: 'un',
          qty: 2,
          unitPrice: 12,
          lineTotal: 24,
        },
      ],
      notes: 'sem granola',
      sessionId: 's1',
    });
    prepareTableDraftForSession('t1', 's1');
    expect(getTableDraft('t1').cart).toHaveLength(1);
    expect(getTableDraft('t1').notes).toBe('sem granola');
    expect(getTableDraft('t1').sessionId).toBe('s1');
  });

  it('resets cart and notes when the session changes', () => {
    setTableDraft('t1', {
      cart: [
        {
          key: 'p1',
          productId: 'p1',
          productName: 'Açaí',
          productSku: 'ACAI',
          unit: 'un',
          qty: 1,
          unitPrice: 12,
          lineTotal: 12,
        },
      ],
      notes: 'sem granola',
      sessionId: 's1',
    });
    prepareTableDraftForSession('t1', 's2');
    expect(getTableDraft('t1').cart).toEqual([]);
    expect(getTableDraft('t1').notes).toBe('');
    expect(getTableDraft('t1').sessionId).toBe('s2');
  });

  it('keeps an empty cart after a session switch so a later reopen cannot restore the previous cart', () => {
    setTableDraft('t1', {
      cart: [
        {
          key: 'p1',
          productId: 'p1',
          productName: 'Açaí',
          productSku: 'ACAI',
          unit: 'un',
          qty: 1,
          unitPrice: 12,
          lineTotal: 12,
        },
      ],
      notes: 'sem granola',
      sessionId: 's1',
    });
    prepareTableDraftForSession('t1', 's2');
    prepareTableDraftForSession('t1', 's2');
    expect(getTableDraft('t1').cart).toEqual([]);
    expect(getTableDraft('t1').notes).toBe('');
    expect(getTableDraft('t1').sessionId).toBe('s2');
  });

  it('resets cart and notes when a sheet binds a different sessionId from route params', () => {
    setTableDraft('t1', {
      cart: [
        {
          key: 'p1',
          productId: 'p1',
          productName: 'Açaí',
          productSku: 'ACAI',
          unit: 'un',
          qty: 1,
          unitPrice: 12,
          lineTotal: 12,
        },
      ],
      notes: 'sem granola',
      sessionId: 'sA',
    });
    prepareTableDraftForSession('t1', 'sB');
    expect(getTableDraft('t1').cart).toEqual([]);
    expect(getTableDraft('t1').notes).toBe('');
    expect(getTableDraft('t1').sessionId).toBe('sB');
  });

  it('clears every table draft', () => {
    setTableDraft('t1', { notes: 'mesa 1', sessionId: 's1' });
    setTableDraft('t2', { notes: 'mesa 2', sessionId: 's2' });
    clearAllTableDrafts();
    expect(getTableDraft('t1').notes).toBe('');
    expect(getTableDraft('t1').sessionId).toBeNull();
    expect(getTableDraft('t2').notes).toBe('');
    expect(getTableDraft('t2').sessionId).toBeNull();
  });
});

describe('shouldClearDraftsOnEnterpriseChange', () => {
  it('clears drafts when the resolved enterpriseId changes', () => {
    expect(shouldClearDraftsOnEnterpriseChange('ent-a', 'ent-b')).toBe(true);
    expect(shouldClearDraftsOnEnterpriseChange('ent-a', null)).toBe(true);
  });

  it('keeps drafts on first resolve or the same tenant', () => {
    expect(shouldClearDraftsOnEnterpriseChange(null, 'ent-a')).toBe(false);
    expect(shouldClearDraftsOnEnterpriseChange('ent-a', 'ent-a')).toBe(false);
  });
});
