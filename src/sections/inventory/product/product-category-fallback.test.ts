import { it, expect, describe } from 'vitest';

import {
  resolveLookupCategory,
  PRODUCT_CREATE_DEFAULT_CATEGORY,
} from './product-category-fallback';

const OPTIONS = ['Açaí Processado', 'Insumos', 'Outros'];

describe('resolveLookupCategory', () => {
  it('sets Outros on create when category is still the default', () => {
    expect(
      resolveLookupCategory({
        currentCategory: PRODUCT_CREATE_DEFAULT_CATEGORY,
        options: OPTIONS,
        isEdit: false,
      })
    ).toBe('Outros');
  });

  it('sets Outros on create when category is empty', () => {
    expect(
      resolveLookupCategory({
        currentCategory: '',
        options: OPTIONS,
        isEdit: false,
      })
    ).toBe('Outros');
  });

  it('keeps a category the user already chose on create', () => {
    expect(
      resolveLookupCategory({
        currentCategory: 'Insumos',
        options: OPTIONS,
        isEdit: false,
      })
    ).toBeUndefined();
  });

  it('keeps the saved category on edit', () => {
    expect(
      resolveLookupCategory({
        currentCategory: 'Açaí Processado',
        options: OPTIONS,
        isEdit: true,
        savedCategory: 'Açaí Processado',
      })
    ).toBeUndefined();
  });

  it('sets Outros on edit when saved category is empty', () => {
    expect(
      resolveLookupCategory({
        currentCategory: '',
        options: OPTIONS,
        isEdit: true,
        savedCategory: '',
      })
    ).toBe('Outros');
  });

  it('matches Outro when that is the option label', () => {
    expect(
      resolveLookupCategory({
        currentCategory: PRODUCT_CREATE_DEFAULT_CATEGORY,
        options: ['Açaí Processado', 'Outro'],
        isEdit: false,
      })
    ).toBe('Outro');
  });
});