/**
 * Pure password-reset helpers. No Firebase or React Native imports (vitest-safe).
 */

// ----------------------------------------------------------------------

export type PasswordResetFailure = 'too-many-requests' | 'user-not-found' | 'failed';

export function firstSearchParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return (value[0] ?? '').trim();
  if (typeof value === 'string') return value.trim();
  return '';
}

export function isResetEmailFormat(email: string): boolean {
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return false;
  if (trimmed.indexOf('@', at + 1) !== -1) return false;
  const domain = trimmed.slice(at + 1);
  const dot = domain.indexOf('.');
  return dot > 0 && dot < domain.length - 1;
}

export function classifyPasswordResetError(message: string): PasswordResetFailure {
  if (message.includes('too-many-requests')) return 'too-many-requests';
  if (message.includes('user-not-found')) return 'user-not-found';
  return 'failed';
}