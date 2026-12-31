import type { TypographyOptions } from '@mui/material/styles/createTypography';

import { tokens } from '@erp/design-tokens';

import { setFont, pxToRem, responsiveFontSizes } from '../styles/utils';

// ----------------------------------------------------------------------

declare module '@mui/material/styles' {
  interface TypographyVariants {
    fontSecondaryFamily: React.CSSProperties['fontFamily'];
    fontWeightSemiBold: React.CSSProperties['fontWeight'];
  }
  interface TypographyVariantsOptions {
    fontSecondaryFamily?: React.CSSProperties['fontFamily'];
    fontWeightSemiBold?: React.CSSProperties['fontWeight'];
  }
  interface ThemeVars {
    typography: Theme['typography'];
  }
}

// ----------------------------------------------------------------------

export const defaultFont = tokens.typography.fontFamily;

export const primaryFont = setFont(defaultFont);

export const secondaryFont = setFont(tokens.typography.fontSecondaryFamily);

// ----------------------------------------------------------------------

export const typography: TypographyOptions = {
  fontFamily: primaryFont,
  fontSecondaryFamily: secondaryFont,
  fontWeightLight: `${tokens.typography.fontWeightLight}`,
  fontWeightRegular: `${tokens.typography.fontWeightRegular}`,
  fontWeightMedium: `${tokens.typography.fontWeightMedium}`,
  fontWeightSemiBold: `${tokens.typography.fontWeightSemiBold}`,
  fontWeightBold: `${tokens.typography.fontWeightBold}`,
  h1: {
    fontWeight: tokens.typography.fontWeightExtraBold,
    lineHeight: 80 / 64,
    fontSize: pxToRem(tokens.typography.scale.h1),
    fontFamily: secondaryFont,
    ...responsiveFontSizes({ sm: 52, md: 58, lg: 64 }),
  },
  h2: {
    fontWeight: tokens.typography.fontWeightExtraBold,
    lineHeight: 64 / 48,
    fontSize: pxToRem(tokens.typography.scale.h2),
    fontFamily: secondaryFont,
    ...responsiveFontSizes({ sm: 40, md: 44, lg: 48 }),
  },
  h3: {
    fontWeight: tokens.typography.fontWeightBold,
    lineHeight: 1.5,
    fontSize: pxToRem(tokens.typography.scale.h3),
    fontFamily: secondaryFont,
    ...responsiveFontSizes({ sm: 26, md: 30, lg: 32 }),
  },
  h4: {
    fontWeight: tokens.typography.fontWeightBold,
    lineHeight: 1.5,
    fontSize: pxToRem(tokens.typography.scale.h4),
    ...responsiveFontSizes({ sm: 20, md: 24, lg: 24 }),
  },
  h5: {
    fontWeight: tokens.typography.fontWeightBold,
    lineHeight: 1.5,
    fontSize: pxToRem(tokens.typography.scale.h5),
    ...responsiveFontSizes({ sm: 19, md: 20, lg: 20 }),
  },
  h6: {
    fontWeight: tokens.typography.fontWeightSemiBold,
    lineHeight: 28 / 18,
    fontSize: pxToRem(tokens.typography.scale.h6),
    ...responsiveFontSizes({ sm: 18, md: 18, lg: 18 }),
  },
  subtitle1: {
    fontWeight: tokens.typography.fontWeightSemiBold,
    lineHeight: 1.5,
    fontSize: pxToRem(tokens.typography.scale.subtitle1),
  },
  subtitle2: {
    fontWeight: tokens.typography.fontWeightSemiBold,
    lineHeight: 22 / 14,
    fontSize: pxToRem(tokens.typography.scale.subtitle2),
  },
  body1: {
    lineHeight: 1.5,
    fontSize: pxToRem(tokens.typography.scale.body1),
  },
  body2: {
    lineHeight: 22 / 14,
    fontSize: pxToRem(tokens.typography.scale.body2),
  },
  caption: {
    lineHeight: 1.5,
    fontSize: pxToRem(tokens.typography.scale.caption),
  },
  overline: {
    fontWeight: tokens.typography.fontWeightBold,
    lineHeight: 1.5,
    fontSize: pxToRem(tokens.typography.scale.overline),
    textTransform: 'uppercase',
  },
  button: {
    fontWeight: tokens.typography.fontWeightBold,
    lineHeight: 24 / 14,
    fontSize: pxToRem(tokens.typography.scale.button),
    textTransform: 'unset',
  },
};
