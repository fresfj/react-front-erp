import tokens from '../tokens.json';

export const recipes = {
  button: {
    height: { small: 30, medium: 36, large: 48 },
    minTouch: tokens.touch.min,
    paddingX: {
      contained: { small: 8, medium: 12, large: 16 },
      text: { small: 4, medium: 8, large: 10 },
    },
    fontWeight: tokens.typography.fontWeightBold,
    fontSize: tokens.typography.scale.button,
    radius: tokens.radius.md,
    variants: ['contained', 'outlined', 'text', 'soft'] as const,
    softAlpha: 0.16,
  },
  input: {
    radius: tokens.radius.md,
    borderAlpha: 0.2,
    fontSize: 16,
    minHeight: tokens.touch.min,
  },
  card: {
    radius: tokens.radius.lg,
    padding: 24,
  },
  alert: {
    radius: tokens.radius.md,
    titleWeight: tokens.typography.fontWeightSemiBold,
  },
  chip: {
    radius: tokens.radius.chip,
    fontWeight: tokens.typography.fontWeightMedium,
    softAlpha: 0.16,
  },
  sheet: {
    radius: tokens.radius.lg,
    padding: 24,
  },
  tabs: {
    minHeight: 48,
    inactiveWeight: tokens.typography.fontWeightMedium,
    activeWeight: tokens.typography.fontWeightSemiBold,
    fontSize: tokens.typography.scale.body2,
  },
} as const;