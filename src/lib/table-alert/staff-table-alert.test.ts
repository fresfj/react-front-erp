import { it, expect, describe } from 'vitest';

import {
  collectStaffPushTokens,
  formatStaffTableAlertCopy,
  STAFF_ALERT_VIBRATE_PATTERN,
  staffShouldReceiveTableAlert,
} from './staff-table-alert';

describe('formatStaffTableAlertCopy', () => {
  it('describes a waiter call with the table number', () => {
    expect(
      formatStaffTableAlertCopy({
        type: 'waiter_call',
        tableNumber: '01',
        customerName: 'Ana',
      })
    ).toEqual({
      title: 'Mesa 01 está chamando o garçom',
      body: 'Solicitante: Ana',
    });
  });

  it('describes a bill request', () => {
    expect(
      formatStaffTableAlertCopy({
        type: 'bill_payment_table',
        tableNumber: '04',
        tableArea: 'Salão',
      })
    ).toEqual({
      title: 'Mesa 04 pediu a conta',
      body: 'Área: Salão',
    });
  });
});

describe('staffShouldReceiveTableAlert', () => {
  it('notifies admin, gestor, table staff and the assigned waiter', () => {
    expect(staffShouldReceiveTableAlert({ role: 'admin' })).toBe(true);
    expect(staffShouldReceiveTableAlert({ role: 'gestor' })).toBe(true);
    expect(
      staffShouldReceiveTableAlert({ role: 'operador', permissions: ['tables'] })
    ).toBe(true);
    expect(
      staffShouldReceiveTableAlert({
        role: 'operador',
        permissions: ['customers'],
        uid: 'waiter-1',
        waiterUid: 'waiter-1',
      })
    ).toBe(true);
  });

  it('skips inactive members and operators without table or POS access', () => {
    expect(staffShouldReceiveTableAlert({ role: 'admin', active: false })).toBe(false);
    expect(
      staffShouldReceiveTableAlert({ role: 'operador', permissions: ['customers'] })
    ).toBe(false);
  });
});

describe('collectStaffPushTokens', () => {
  it('collects unique tokens only from eligible staff', () => {
    expect(
      collectStaffPushTokens(
        [
          { uid: 'a1', role: 'admin', fcmTokens: ['tok-admin', 'tok-shared'] },
          { uid: 'w1', role: 'operador', permissions: ['tables'], fcmTokens: ['tok-waiter'] },
          { uid: 'c1', role: 'operador', permissions: ['customers'], fcmTokens: ['tok-skip'] },
          { uid: 'x1', role: 'gestor', active: false, fcmTokens: ['tok-off'] },
          { uid: 'w2', role: 'operador', permissions: ['customers'], fcmTokens: ['tok-shared'] },
        ],
        'w2'
      )
    ).toEqual(['tok-admin', 'tok-shared', 'tok-waiter']);
  });
});

describe('STAFF_ALERT_VIBRATE_PATTERN', () => {
  it('uses a repeating pulse that a phone can feel', () => {
    expect(STAFF_ALERT_VIBRATE_PATTERN.length).toBeGreaterThan(2);
    expect(STAFF_ALERT_VIBRATE_PATTERN.every((step) => step > 0)).toBe(true);
  });
});
