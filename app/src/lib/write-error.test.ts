import { describe, expect, it } from 'vitest';

import type { LocaleKey } from '@/i18n';

import { isAbortedWriteError, isOfflineWriteError, mapWriteError } from './write-error';

const t = (key: LocaleKey) => key;

describe('isOfflineWriteError', () => {
  it('detects unavailable code', () => {
    expect(isOfflineWriteError({ code: 'unavailable' })).toBe(true);
  });

  it('detects offline message', () => {
    expect(isOfflineWriteError({ message: 'Failed to fetch' })).toBe(true);
  });

  it('ignores generic errors', () => {
    expect(isOfflineWriteError({ code: 'permission-denied', message: 'nope' })).toBe(false);
  });
});

describe('mapWriteError', () => {
  it('maps offline to the no-network key', () => {
    expect(
      mapWriteError({ code: 'unavailable' }, t, {
        noNetwork: 'tables.error.noNetwork',
        generic: 'tables.error.generic',
      })
    ).toBe('tables.error.noNetwork');
  });

  it('maps cash closed domain errors', () => {
    expect(
      mapWriteError({ message: 'Abra o caixa no ERP antes de continuar.' }, t, {
        noNetwork: 'tables.error.noNetwork',
        generic: 'tables.error.generic',
        cashClosed: 'tables.error.cashClosed',
      })
    ).toBe('tables.error.cashClosed');
  });

  it('does not return a raw Firebase message', () => {
    expect(
      mapWriteError({ message: 'Firebase: Error (auth/internal-error).' }, t, {
        noNetwork: 'pos.error.noNetwork',
        generic: 'pos.error.generic',
      })
    ).toBe('pos.error.generic');
  });

  it('maps functions/permission-denied to error.permissionDenied', () => {
    expect(
      mapWriteError({ code: 'functions/permission-denied' }, t, {
        noNetwork: 'tables.error.noNetwork',
        generic: 'tables.error.deliver',
      })
    ).toBe('error.permissionDenied');
  });

  it('maps functions/aborted to the aborted key', () => {
    expect(isAbortedWriteError({ code: 'functions/aborted' })).toBe(true);
    expect(
      mapWriteError({ code: 'functions/aborted' }, t, {
        noNetwork: 'tables.error.noNetwork',
        generic: 'tables.error.settle',
        aborted: 'tables.error.aborted',
      })
    ).toBe('tables.error.aborted');
  });
});
