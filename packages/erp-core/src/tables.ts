export type DiningTableStatus = 'available' | 'occupied' | 'closing';

export type TablePendingAlert = {
  id: string;
  type: 'waiter_call' | 'bill_payment_online' | 'bill_payment_table';
  tableId: string;
  tableNumber: string;
  tableArea?: string;
  sessionId?: string;
  waiterName?: string;
  customerName?: string;
  amount?: number;
  paymentMethod?: string;
  splitMode?: string;
  includeServiceFee?: boolean;
  createdAt: string;
};

export type DiningTable = {
  id: string;
  number: string;
  label?: string;
  area?: string;
  capacity?: number;
  qrCodeSlug: string;
  status: DiningTableStatus;
  acceptingOrders: boolean;
  activeSessionId?: string;
  waiterUid?: string;
  waiterName?: string;
  customerName?: string;
  customerPhone?: string;
  pendingAlert?: TablePendingAlert;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type TableSessionStatus = 'open' | 'closed';

export type TableSession = {
  id: string;
  tableId: string;
  tableNumber: string;
  status: TableSessionStatus;
  openedByType: 'waiter' | 'customer';
  waiterUid?: string;
  waiterName?: string;
  customerName?: string;
  customerPhone?: string;
  orderIds: string[];
  subtotal: number;
  serviceFeePercent?: number;
  serviceFeeAmount?: number;
  total: number;
  amountPaid?: number;
  remainingSubtotal?: number;
  allocatedSubtotal?: number;
  paidItemKeys?: string[];
  saleIds?: string[];
  peopleSplitCount?: number;
  peopleSharesPaid?: number;
  saleId?: string;
  cashSessionId?: string;
  openedAt: string;
  closedAt?: string;
  claimedAt?: string;
  claimedBy?: 'customer' | 'waiter';
  updatedAt: string;
};