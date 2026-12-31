export type TenantRole = 'admin' | 'gestor' | 'operador';

export type MemberPermissionKey =
  | 'pos'
  | 'tables'
  | 'customers'
  | 'cash_close'
  | 'batches_read'
  | 'products'
  | 'suppliers'
  | 'processing'
  | 'batches_write'
  | 'dre';

export const DEFAULT_OPERATOR_PERMISSIONS: MemberPermissionKey[] = [
  'pos',
  'customers',
  'cash_close',
  'batches_read',
];

export const ALL_MEMBER_PERMISSION_KEYS: MemberPermissionKey[] = [
  'pos',
  'tables',
  'customers',
  'cash_close',
  'batches_read',
  'products',
  'suppliers',
  'processing',
  'batches_write',
  'dre',
];

export function getEffectivePermissions(
  role?: TenantRole | string | null,
  customPermissions?: string[] | null
): Set<MemberPermissionKey> {
  if (role === 'admin' || role === 'gestor') {
    return new Set(ALL_MEMBER_PERMISSION_KEYS);
  }
  if (Array.isArray(customPermissions) && customPermissions.length > 0) {
    return new Set(customPermissions as MemberPermissionKey[]);
  }
  return new Set(DEFAULT_OPERATOR_PERMISSIONS);
}

export function canAccessWaiterApp(
  role?: TenantRole | string | null,
  customPermissions?: string[] | null
): boolean {
  return getEffectivePermissions(role, customPermissions).has('tables');
}

export function canAccessWaiterPos(
  role?: TenantRole | string | null,
  customPermissions?: string[] | null
): boolean {
  const perms = getEffectivePermissions(role, customPermissions);
  return perms.has('pos') && perms.has('batches_read');
}