export function sanitizeCashAmountInput(raw: string): string {
  const cleaned = String(raw ?? '').replace(/[^\d.,]/g, '');
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  const sepIndex = Math.max(lastComma, lastDot);

  if (sepIndex < 0) {
    return cleaned;
  }

  const integerPart = cleaned.slice(0, sepIndex).replace(/[.,]/g, '');
  const decimalPart = cleaned.slice(sepIndex + 1).replace(/[.,]/g, '');
  return `${integerPart}${cleaned[sepIndex]}${decimalPart}`;
}

export function parseCashAmountInput(raw: string): number {
  const sanitized = sanitizeCashAmountInput(raw);
  if (!sanitized) return 0;

  const hasComma = sanitized.includes(',');
  const hasDot = sanitized.includes('.');
  let normalized = sanitized;

  if (hasComma && hasDot) {
    if (sanitized.lastIndexOf(',') > sanitized.lastIndexOf('.')) {
      normalized = sanitized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = sanitized.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = sanitized.replace(',', '.');
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100) / 100;
}
