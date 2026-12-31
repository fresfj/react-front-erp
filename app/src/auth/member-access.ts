import type { TenantRole } from '@/auth/claims';

export type WaiterMemberSnapshot = {
  active?: boolean;
} | null;

/**
 * Admin/gestor with a valid store claim may enter even without members/{uid}.
 * Operador still needs the member doc. Inactive members stay blocked.
 */
export function isWaiterMemberBlocked(
  role: TenantRole | string | null,
  memberDoc: WaiterMemberSnapshot
): boolean {
  if (memberDoc?.active === false) return true;
  if (!memberDoc) return role !== 'admin' && role !== 'gestor';
  return false;
}
