import '@/global.css';

import { Platform } from 'react-native';

import { recipes, tokens } from '@erp/design-tokens';

export type ColorSchemeName = 'light' | 'dark';

export function hexAlpha(hex: string, opacity: number): string {
  const alpha = Math.round(opacity * 255)
    .toString(16)
    .padStart(2, '0');
  return `${hex}${alpha}`;
}

export function getThemeColors(scheme: ColorSchemeName) {
  return {
    primary: tokens.color.primary,
    secondary: tokens.color.secondary,
    info: tokens.color.info,
    success: tokens.color.success,
    warning: tokens.color.warning,
    error: tokens.color.error,
    grey: tokens.color.grey,
    common: tokens.color.common,
    text: tokens.color.text[scheme],
    background: tokens.color.background[scheme],
    action: {
      ...tokens.color.action,
      active: tokens.color.action[scheme].active,
    },
  };
}

export { recipes, tokens };

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
