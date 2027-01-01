/**
 * Pure table-card visual state. No React Native imports (vitest-safe).
 */

export type TableCardStatusKind = 'free' | 'occupied' | 'alert';
export type TableCardBorderKind = TableCardStatusKind;
export type TableCardIconKind = TableCardStatusKind;
export type TableCardTotalKind = 'empty' | 'amount';

export type TableCardVisual = {
  hasAlert: boolean;
  isOccupied: boolean;
  statusKind: TableCardStatusKind;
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
  const statusKind: TableCardStatusKind = hasAlert ? 'alert' : isOccupied ? 'occupied' : 'free';

  return {
    hasAlert,
    isOccupied,
    statusKind,
    borderKind: statusKind,
    iconKind: statusKind,
    totalKind: input.tableTotal > 0 ? 'amount' : 'empty',
  };
}
