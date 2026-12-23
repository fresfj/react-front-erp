import { it, expect, describe } from 'vitest';

import { sanitizeRecipeItems, calculateRecipeTheoreticalCost } from '../recipe-cost';

describe('recipe-cost', () => {
  it('sanitizes recipe items removing self-references, zero qtys and merging duplicates', () => {
    const result = sanitizeRecipeItems(
      [
        { ingredientId: 'self-id', ingredientName: 'Self', unit: 'un', qtyPerUnit: 1 },
        { ingredientId: 'raw-1', ingredientName: 'Açaí Polpa', unit: 'kg', qtyPerUnit: 0.3 },
        { ingredientId: 'raw-1', ingredientName: 'Açaí Polpa', unit: 'kg', qtyPerUnit: 0.2 },
        { ingredientId: 'raw-2', ingredientName: 'Copo 500ml', unit: 'un', qtyPerUnit: 0 },
        { ingredientId: 'raw-3', ingredientName: 'Tampa', unit: 'un', qtyPerUnit: 1 },
      ],
      'self-id'
    );

    expect(result).toHaveLength(2);
    expect(result[0].ingredientId).toBe('raw-1');
    expect(result[0].qtyPerUnit).toBe(0.5);
    expect(result[1].ingredientId).toBe('raw-3');
  });

  it('calculates theoretical cost and tracks ingredients without unit cost', () => {
    const productsById = new Map([
      ['raw-1', { id: 'raw-1', name: 'Açaí Polpa', unit: 'kg', costPrice: 20 }],
      ['raw-2', { id: 'raw-2', name: 'Copo 500ml', unit: 'un', costPrice: 0.8 }],
      ['raw-3', { id: 'raw-3', name: 'Colher', unit: 'un', costPrice: undefined }],
    ]);

    const summary = calculateRecipeTheoreticalCost(
      [
        { ingredientId: 'raw-1', ingredientName: 'Açaí Polpa', unit: 'kg', qtyPerUnit: 0.4 },
        { ingredientId: 'raw-2', ingredientName: 'Copo 500ml', unit: 'un', qtyPerUnit: 1 },
        { ingredientId: 'raw-3', ingredientName: 'Colher', unit: 'un', qtyPerUnit: 1 },
      ],
      productsById
    );

    expect(summary.totalCost).toBe(8.8);
    expect(summary.missingCostCount).toBe(1);
    expect(summary.lines[0].lineCost).toBe(8);
    expect(summary.lines[2].hasUnitCost).toBe(false);
  });
});
