export const ICON_MAP = {
  tables: 'table-furniture',
  alerts: 'bell-outline',
  pos: 'cash-register',
  account: 'account-outline',
  settings: 'cog-outline',
  'sound-on': 'volume-high',
  'sound-off': 'volume-off',
  'chevron-right': 'chevron-right',
  logout: 'logout',
  eye: 'eye-outline',
  'eye-off': 'eye-off-outline',
  check: 'check',
  'alert-circle': 'alert-circle-outline',
  email: 'email-outline',
  lock: 'lock-outline',
} as const;

export type IconName = keyof typeof ICON_MAP;
