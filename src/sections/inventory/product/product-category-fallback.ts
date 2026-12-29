export const PRODUCT_CREATE_DEFAULT_CATEGORY = 'Açaí Processado';

type ResolveLookupCategoryInput = {
  currentCategory?: string;
  options: string[];
  isEdit: boolean;
  savedCategory?: string;
};

function normalizeCategory(value?: string): string {
  return value?.trim() ?? '';
}

function findOutrosOption(options: string[]): string {
  const match = options.find((option) => /^(outros|outro)$/i.test(option.trim()));
  return match?.trim() || 'Outros';
}

export function resolveLookupCategory({
  currentCategory,
  options,
  isEdit,
  savedCategory,
}: ResolveLookupCategoryInput): string | undefined {
  const current = normalizeCategory(currentCategory);
  const saved = normalizeCategory(savedCategory);

  if (isEdit && saved) {
    return undefined;
  }

  if (!isEdit && current && current.toLowerCase() !== PRODUCT_CREATE_DEFAULT_CATEGORY.toLowerCase()) {
    return undefined;
  }

  return findOutrosOption(options);
}