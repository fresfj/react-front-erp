/**
 * Pure table-card visual state. No React Native imports (vitest-safe).
 */

export type TableCardBorderKind = 'quiet' | 'alert';
export type TableCardIconKind = 'quiet' | 'alert';
export type TableCardTotalKind = 'empty' | 'amount';

export type TableCardVisual = {
  hasAlert: boolean;
  isOccupied: boolean;
  borderKind: TableCardBorderKind;
  iconKind: TableCardIconKind;
  totalKind: TableCardTotalKind;
};

export function resolveTableCardVisual(input: {
  pendingAlertId?: string | null;
  status: string;
  openSessionsCount: number;
  tableTotal: number;
}): TableCardVisual {
  const hasAlert = Boolean(input.pendingAlertId);
  const isOccupied = input.status === 'occupied' || input.openSessionsCount > 0;

  return {
    hasAlert,
    isOccupied,
    borderKind: hasAlert ? 'alert' : 'quiet',
    iconKind: hasAlert ? 'alert' : 'quiet',
    totalKind: input.tableTotal > 0 ? 'amount' : 'empty',
  };
}
