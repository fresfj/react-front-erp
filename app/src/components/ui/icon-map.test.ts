import { describe, expect, it } from 'vitest';

import { ICON_MAP } from './icon-map';

const REQUIRED = [
  'tables',
  'alerts',
  'pos',
  'account',
  'settings',
  'sound-on',
  'sound-off',
  'chevron-right',
  'language',
  'theme',
  'store',
  'payment',
  'logout',
  'eye',
  'eye-off',
  'check',
  'alert-circle',
  'email',
  'lock',
] as const;

describe('ICON_MAP', () => {
  it('has every required waiter glyph', () => {
    for (const name of REQUIRED) {
      expect(ICON_MAP[name]).toBeTruthy();
    }
  });
});
