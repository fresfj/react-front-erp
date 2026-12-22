/**
 * In-memory POS cart store to survive accidental remounts when toggling POS focus mode,
 * while ensuring clean resets on sale completion and "Nova venda" navigation.
 */
let savedPosCart: unknown[] = [];

export function getSavedPosCart<T>(): T[] {
  return savedPosCart as T[];
}

export function setSavedPosCart<T>(rows: T[]): void {
  savedPosCart = rows;
}

export function clearSavedPosCart(): void {
  savedPosCart = [];
}
