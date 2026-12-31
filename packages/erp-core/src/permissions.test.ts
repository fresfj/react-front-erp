import { describe, expect, it } from 'vitest';

import {
  canAccessWaiterApp,
  canAccessWaiterPos,
  getEffectivePermissions,
} from './permissions';

describe('getEffectivePermissions', () => {
  it('gives admin and gestor every key', () => {
    expect(getEffectivePermissions('admin').has('tables')).toBe(true);
    expect(getEffectivePermissions('gestor').has('dre')).toBe(true);
  });

  it('uses custom operador permissions when present', () => {
    const perms = getEffectivePermissions('operador', ['tables']);
    expect(perms.has('tables')).toBe(true);
    expect(perms.has('pos')).toBe(false);
  });

  it('falls back to default operador permissions', () => {
    const perms = getEffectivePermissions('operador', null);
    expect(perms.has('pos')).toBe(true);
    expect(perms.has('tables')).toBe(false);
  });
});

describe('canAccessWaiterApp', () => {
  it('allows admin, gestor, and operador with tables', () => {
    expect(canAccessWaiterApp('admin')).toBe(true);
    expect(canAccessWaiterApp('gestor')).toBe(true);
    expect(canAccessWaiterApp('operador', ['tables'])).toBe(true);
  });

  it('blocks operador without tables and missing role', () => {
    expect(canAccessWaiterApp('operador', ['pos'])).toBe(false);
    expect(canAccessWaiterApp(null)).toBe(false);
  });
});

describe('canAccessWaiterPos', () => {
  it('requires pos and batches_read for operador', () => {
    expect(canAccessWaiterPos('operador', ['pos', 'batches_read'])).toBe(true);
    expect(canAccessWaiterPos('operador', ['pos'])).toBe(false);
    expect(canAccessWaiterPos('admin')).toBe(true);
  });
});