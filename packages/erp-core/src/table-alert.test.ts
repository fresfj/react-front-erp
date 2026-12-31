import { describe, expect, it } from 'vitest';

import { formatStaffTableAlertCopy, STAFF_ALERT_VIBRATE_PATTERN } from './table-alert';

describe('formatStaffTableAlertCopy', () => {
  it('describes the three table alerts', () => {
    expect(formatStaffTableAlertCopy({ type: 'waiter_call', tableNumber: '01', customerName: 'Ana' })).toEqual({
      title: 'Mesa 01 está chamando o garçom',
      body: 'Solicitante: Ana',
    });
    expect(formatStaffTableAlertCopy({ type: 'bill_payment_table', tableNumber: '04', tableArea: 'Salão' })).toEqual({
      title: 'Mesa 04 pediu a conta',
      body: 'Área: Salão',
    });
    expect(formatStaffTableAlertCopy({ type: 'bill_payment_online', tableNumber: '02', waiterName: 'João' })).toEqual({
      title: 'Mesa 02 está pagando online',
      body: 'Garçom da mesa: João',
    });
  });
});

describe('STAFF_ALERT_VIBRATE_PATTERN', () => {
  it('matches the ERP pulse', () => {
    expect(STAFF_ALERT_VIBRATE_PATTERN).toEqual([220, 80, 220, 80, 420]);
  });
});