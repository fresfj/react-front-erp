/* eslint-disable import/no-extraneous-dependencies -- vitest is installed at repository root */
import { it, expect, describe } from 'vitest';

import { tokens, recipes } from './index';

describe('design tokens', () => {
  it('locks CRM brand measures', () => {
    expect(tokens.color.primary.main).toBe('#00A76F');
    expect(tokens.color.grey['500']).toBe('#919EAB');
    expect(tokens.color.success.main).toBe('#22C55E');
    expect(tokens.color.presets.cyan.main).toBe('#078DEE');
    expect(tokens.radius.md).toBe(8);
    expect(tokens.radius.lg).toBe(16);
    expect(tokens.radius.chip).toBe(10);
    expect(tokens.spacing.unit).toBe(8);
    expect(tokens.touch.min).toBe(44);
    expect(tokens.typography.fontFamily).toBe('Public Sans');
    expect(tokens.typography.fontSecondaryFamily).toBe('Barlow');
    expect(tokens.typography.scale.h1).toBe(40);
    expect(tokens.shadow.custom.light.card).toContain('145, 158, 171');
  });

  it('locks button recipe', () => {
    expect(recipes.button.height.large).toBe(48);
    expect(recipes.button.height.medium).toBe(36);
    expect(recipes.button.minTouch).toBe(44);
    expect(recipes.input.fontSize).toBe(16);
    expect(recipes.card.padding).toBe(24);
  });
});