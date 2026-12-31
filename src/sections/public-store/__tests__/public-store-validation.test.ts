import { it, expect, describe } from 'vitest';

import {
  TableOrderSchema,
  TableClaimSchema,
  buildSchedulingDays,
  validateCheckoutForm,
  buildSchedulingTimeSlots,
  PublicOrdersLookupSchema,
  validateSchedulingSelection,
} from '../public-store-validation';

describe('public-store-validation', () => {
  it('valida campos obrigatórios do pedido na mesa (primeiro nome + telefone)', () => {
    const fail = TableOrderSchema.safeParse({ firstName: '', phone: '1199' });
    expect(fail.success).toBe(false);

    const ok = TableOrderSchema.safeParse({
      firstName: 'Carlos',
      phone: '(91) 98888-7777',
      notes: 'Sem cebola',
    });
    expect(ok.success).toBe(true);
  });

  it('valida reivindicação da comanda (nome + telefone completo)', () => {
    expect(TableClaimSchema.safeParse({ firstName: 'J', phone: '1199' }).success).toBe(false);
    expect(
      TableClaimSchema.safeParse({ firstName: 'Joao', phone: '(91) 98888-7777' }).success
    ).toBe(true);
  });

  it('valida campos obrigatórios da consulta de Meus Pedidos', () => {
    const fail = PublicOrdersLookupSchema.safeParse({ phone: '', firstName: 'A' });
    expect(fail.success).toBe(false);

    const ok = PublicOrdersLookupSchema.safeParse({
      phone: '(91) 98888-7777',
      firstName: 'Francisco',
    });
    expect(ok.success).toBe(true);
  });

  it('valida todos os campos obrigatórios no checkout de entrega', () => {
    const res = validateCheckoutForm({
      isTableMode: false,
      deliveryType: 'delivery',
      customerPhone: '',
      customerName: '',
      cep: '123',
      street: '',
      number: '',
      neighborhood: '',
      city: '',
      state: '',
    });
    expect(res.valid).toBe(false);
    expect(res.firstErrorField).toBe('customerPhone');
    expect(res.errors.customerPhone).toBeTruthy();
    expect(res.errors.customerName).toBeTruthy();
    expect(res.errors.cep).toBeTruthy();
    expect(res.errors.street).toBeTruthy();
    expect(res.errors.number).toBeTruthy();
    expect(res.errors.neighborhood).toBeTruthy();
    expect(res.errors.city).toBeTruthy();
    expect(res.errors.state).toBeTruthy();
  });

  it('permite checkout em modo mesa exigindo apenas o nome do cliente', () => {
    const fail = validateCheckoutForm({
      isTableMode: true,
      deliveryType: 'pickup',
      customerPhone: '',
      customerName: '',
      cep: '',
      street: '',
      number: '',
      neighborhood: '',
      city: '',
      state: '',
    });
    expect(fail.valid).toBe(false);
    expect(fail.firstErrorField).toBe('customerName');

    const ok = validateCheckoutForm({
      isTableMode: true,
      deliveryType: 'pickup',
      customerPhone: '',
      customerName: 'Maria',
      cep: '',
      street: '',
      number: '',
      neighborhood: '',
      city: '',
      state: '',
    });
    expect(ok.valid).toBe(true);
  });

  describe('scheduling helpers', () => {
    it('buildSchedulingDays retorna Hoje, Amanhã e dias subsequentes até daysCount', () => {
      // Saturday, 2026-12-19 10:00 local time
      const now = new Date(2026, 11, 19, 10, 0, 0);
      const days = buildSchedulingDays(now, 7);

      expect(days).toHaveLength(7);
      expect(days[0]).toEqual({ dateKey: '2026-12-19', label: 'Hoje', dayOfWeek: 6 });
      expect(days[1]).toEqual({ dateKey: '2026-12-20', label: 'Amanhã', dayOfWeek: 0 });
      expect(days[2]).toEqual({ dateKey: '2026-12-21', label: 'Seg, 21/12', dayOfWeek: 1 });
      expect(days[6]).toEqual({ dateKey: '2026-12-25', label: 'Sex, 25/12', dayOfWeek: 5 });
    });

    it('buildSchedulingTimeSlots para hoje filtra horários com pelo menos 60 min de antecedência', () => {
      // Saturday, 2026-12-19 10:15 local time -> earliest allowed >= 11:15 -> first 30m slot is 11:30
      const now = new Date(2026, 11, 19, 10, 15, 0);
      const slots = buildSchedulingTimeSlots('2026-12-19', now);

      expect(slots.length).toBeGreaterThan(0);
      expect(slots[0].value).toBe('11:30');
      expect(slots[0].label).toBe('11:30');
      expect(slots[slots.length - 1].value).toBe('22:00');
      expect(Date.parse(slots[0].iso)).toBeGreaterThanOrEqual(now.getTime() + 60 * 60 * 1000);
    });

    it('buildSchedulingTimeSlots para dia futuro respeita openingHours e dia fechado', () => {
      const now = new Date(2026, 11, 19, 10, 0, 0);
      const openingHours = [
        { day: 0, open: '09:00', close: '11:00', closed: false }, // Sunday 2026-12-20
        { day: 1, open: '08:00', close: '18:00', closed: true }, // Monday 2026-12-21
      ];

      const sundaySlots = buildSchedulingTimeSlots('2026-12-20', now, openingHours);
      expect(sundaySlots.map((s) => s.value)).toEqual([
        '09:00',
        '09:30',
        '10:00',
        '10:30',
        '11:00',
      ]);

      const mondaySlots = buildSchedulingTimeSlots('2026-12-21', now, openingHours);
      expect(mondaySlots).toEqual([]);
    });

    it('validateSchedulingSelection valida modo now, ausente/inválido, passado e futuro', () => {
      const now = new Date(2026, 11, 19, 10, 0, 0);

      expect(validateSchedulingSelection('now', undefined, now)).toBeNull();
      expect(validateSchedulingSelection('scheduled', undefined, now)).toBe(
        'Selecione a data e o horário do agendamento.'
      );
      expect(validateSchedulingSelection('scheduled', 'not-a-date', now)).toBe(
        'Selecione a data e o horário do agendamento.'
      );
      expect(
        validateSchedulingSelection('scheduled', new Date(2026, 11, 19, 9, 30, 0).toISOString(), now)
      ).toBe('Escolha um horário futuro para o agendamento.');
      expect(
        validateSchedulingSelection('scheduled', new Date(2026, 11, 19, 12, 0, 0).toISOString(), now)
      ).toBeNull();
    });
  });
});
