/**
 * Map write failures to translated UI strings. Never return raw Firebase
 * Error.message to the waiter.
 */

import type { LocaleKey } from '@/i18n';

// ----------------------------------------------------------------------

type Translate = (key: LocaleKey) => string;

function errorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code.toLowerCase() : '';
}

function errorMessage(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' ? message : '';
}

export function isOfflineWriteError(error: unknown): boolean {
  const code = errorCode(error);
  const message = errorMessage(error).toLowerCase();
  if (
    code === 'unavailable' ||
    code === 'auth/network-request-failed' ||
    code.endsWith('/unavailable') ||
    code.includes('network-request-failed')
  ) {
    return true;
  }
  return (
    message.includes('unavailable') ||
    message.includes('offline') ||
    message.includes('network') ||
    message.includes('failed to fetch') ||
    message.includes('internet')
  );
}

function isCashClosedError(error: unknown): boolean {
  const message = errorMessage(error);
  return message.includes('Abra') || message.toLowerCase().includes('caixa');
}

function isNoStockError(error: unknown): boolean {
  return errorMessage(error).includes('Sem lote');
}

function isPermissionDenied(error: unknown): boolean {
  const code = errorCode(error);
  const message = errorMessage(error).toLowerCase();
  return (
    code === 'permission-denied' ||
    code.endsWith('/permission-denied') ||
    message.includes('permission-denied')
  );
}

export function isAbortedWriteError(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'aborted' || code.endsWith('/aborted');
}

export type WriteErrorKeys = {
  noNetwork: LocaleKey;
  generic: LocaleKey;
  cashClosed?: LocaleKey;
  noStock?: LocaleKey;
  aborted?: LocaleKey;
};

/**
 * Translated helper equivalent to web getFirebaseErrorMessage, but UI-safe:
 * only i18n strings, never a raw Firebase English message.
 */
export function mapWriteError(error: unknown, t: Translate, keys: WriteErrorKeys): string {
  if (isOfflineWriteError(error)) return t(keys.noNetwork);
  if (keys.cashClosed && isCashClosedError(error)) return t(keys.cashClosed);
  if (keys.noStock && isNoStockError(error)) return t(keys.noStock);
  if (isPermissionDenied(error)) return t('error.permissionDenied');
  if (keys.aborted && isAbortedWriteError(error)) return t(keys.aborted);
  return t(keys.generic);
}
