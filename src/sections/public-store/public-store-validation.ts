import { z as zod } from 'zod';

import { digitsOnly, isCompletePhoneBr } from 'src/utils/br-docs';

// ----------------------------------------------------------------------

export const TableOrderSchema = zod.object({
  firstName: zod
    .string()
    .trim()
    .min(2, 'Informe seu primeiro nome (mínimo 2 letras).'),
  phone: zod
    .string()
    .trim()
    .refine((val) => isCompletePhoneBr(val), 'Informe um telefone/WhatsApp válido com DDD.'),
  notes: zod.string().max(300, 'Máximo de 300 caracteres.').optional().or(zod.literal('')),
});

export type TableOrderFormValues = zod.infer<typeof TableOrderSchema>;

// ----------------------------------------------------------------------

export const TableClaimSchema = zod.object({
  firstName: zod.string().trim().min(2, 'Informe seu primeiro nome (mínimo 2 letras).'),
  phone: zod
    .string()
    .trim()
    .refine((val) => isCompletePhoneBr(val), 'Informe um telefone/WhatsApp válido com DDD.'),
});
export type TableClaimFormValues = zod.infer<typeof TableClaimSchema>;

// ----------------------------------------------------------------------

export const PublicOrdersLookupSchema = zod.object({
  phone: zod
    .string()
    .trim()
    .refine((val) => isCompletePhoneBr(val), 'Informe um WhatsApp válido com DDD.'),
  firstName: zod
    .string()
    .trim()
    .min(2, 'Informe seu primeiro nome (mínimo 2 letras).'),
});

export type PublicOrdersLookupValues = zod.infer<typeof PublicOrdersLookupSchema>;

// ----------------------------------------------------------------------

export type CheckoutFieldName =
  | 'customerPhone'
  | 'customerName'
  | 'cep'
  | 'street'
  | 'number'
  | 'neighborhood'
  | 'city'
  | 'state';

export type CheckoutFormErrors = Partial<Record<CheckoutFieldName, string>>;

export type CheckoutValidationInput = {
  isTableMode: boolean;
  deliveryType: 'pickup' | 'delivery';
  customerPhone: string;
  customerName: string;
  cep: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
};

const CheckoutBaseSchema = zod
  .object({
    isTableMode: zod.boolean(),
    deliveryType: zod.enum(['pickup', 'delivery']),
    customerPhone: zod.string(),
    customerName: zod.string(),
    cep: zod.string(),
    street: zod.string(),
    number: zod.string(),
    neighborhood: zod.string(),
    city: zod.string(),
    state: zod.string(),
  })
  .superRefine((data, ctx) => {
    if (!data.isTableMode) {
      if (!data.customerPhone.trim()) {
        ctx.addIssue({
          code: zod.ZodIssueCode.custom,
          path: ['customerPhone'],
          message: 'Informe seu WhatsApp com DDD.',
        });
      } else if (!isCompletePhoneBr(data.customerPhone)) {
        ctx.addIssue({
          code: zod.ZodIssueCode.custom,
          path: ['customerPhone'],
          message: 'Informe um número válido com DDD (10 ou 11 dígitos).',
        });
      }
    }

    if (data.customerName.trim().length < 2) {
      ctx.addIssue({
        code: zod.ZodIssueCode.custom,
        path: ['customerName'],
        message: data.isTableMode
          ? 'Informe seu nome para identificar o pedido na mesa.'
          : 'Informe seu nome completo.',
      });
    }

    if (!data.isTableMode && data.deliveryType === 'delivery') {
      const cepDigits = digitsOnly(data.cep);
      if (cepDigits.length > 0 && cepDigits.length !== 8) {
        ctx.addIssue({
          code: zod.ZodIssueCode.custom,
          path: ['cep'],
          message: 'Informe um CEP válido com 8 dígitos.',
        });
      }

      if (data.street.trim().length < 3) {
        ctx.addIssue({
          code: zod.ZodIssueCode.custom,
          path: ['street'],
          message: 'Informe o nome da rua / logradouro.',
        });
      }

      if (!data.number.trim()) {
        ctx.addIssue({
          code: zod.ZodIssueCode.custom,
          path: ['number'],
          message: 'Informe o número (ou S/N).',
        });
      }

      if (data.neighborhood.trim().length < 2) {
        ctx.addIssue({
          code: zod.ZodIssueCode.custom,
          path: ['neighborhood'],
          message: 'Informe o bairro.',
        });
      }

      if (data.city.trim().length < 2) {
        ctx.addIssue({
          code: zod.ZodIssueCode.custom,
          path: ['city'],
          message: 'Informe a cidade.',
        });
      }

      if (data.state.trim().length !== 2) {
        ctx.addIssue({
          code: zod.ZodIssueCode.custom,
          path: ['state'],
          message: 'Informe a UF (2 letras, ex.: PA).',
        });
      }
    }
  });

export function validateCheckoutForm(input: CheckoutValidationInput): {
  valid: boolean;
  errors: CheckoutFormErrors;
  firstErrorField?: CheckoutFieldName;
} {
  const parsed = CheckoutBaseSchema.safeParse(input);
  if (parsed.success) {
    return { valid: true, errors: {} };
  }

  const errors: CheckoutFormErrors = {};
  let firstErrorField: CheckoutFieldName | undefined;

  parsed.error.issues.forEach((issue) => {
    const field = issue.path[0] as CheckoutFieldName | undefined;
    if (field && !errors[field]) {
      errors[field] = issue.message;
      if (!firstErrorField) {
        firstErrorField = field;
      }
    }
  });

  return { valid: false, errors, firstErrorField };
}

// ----------------------------------------------------------------------

export type SchedulingDayOption = {
  dateKey: string;
  label: string;
  dayOfWeek: number;
};

export type SchedulingTimeSlot = {
  value: string;
  label: string;
  iso: string;
};

const WEEKDAY_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseTimeToMinutes(hhmm: string, fallbackMinutes: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return fallbackMinutes;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallbackMinutes;
  }
  return h * 60 + m;
}

export function buildSchedulingDays(
  now: Date = new Date(),
  daysCount = 7
): SchedulingDayOption[] {
  const result: SchedulingDayOption[] = [];
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  for (let i = 0; i < daysCount; i += 1) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    const dayOfWeek = d.getDay();
    const dateKey = toLocalDateKey(d);
    let label: string;
    if (i === 0) {
      label = 'Hoje';
    } else if (i === 1) {
      label = 'Amanhã';
    } else {
      label = `${WEEKDAY_SHORT_PT[dayOfWeek]}, ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
    }
    result.push({ dateKey, label, dayOfWeek });
  }

  return result;
}

export function buildSchedulingTimeSlots(
  dateKey: string,
  now: Date = new Date(),
  openingHours?: Array<{ day: number; open: string; close: string; closed?: boolean }>
): SchedulingTimeSlot[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return [];

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const targetDate = new Date(year, month, day);
  const dayOfWeek = targetDate.getDay();

  const dayHours = openingHours?.find((h) => h.day === dayOfWeek);
  if (dayHours?.closed) return [];

  const openMinutes = dayHours ? parseTimeToMinutes(dayHours.open, 8 * 60) : 8 * 60;
  const closeMinutes = dayHours ? parseTimeToMinutes(dayHours.close, 22 * 60) : 22 * 60;
  if (closeMinutes < openMinutes) return [];

  const isToday = toLocalDateKey(now) === dateKey;
  const minTimestamp = now.getTime() + 60 * 60 * 1000;

  const slots: SchedulingTimeSlot[] = [];
  for (let mins = openMinutes; mins <= closeMinutes; mins += 30) {
    const hours = Math.floor(mins / 60);
    const minutes = mins % 60;
    const slotDate = new Date(year, month, day, hours, minutes, 0, 0);

    if (!isToday || slotDate.getTime() >= minTimestamp) {
      const value = `${pad2(hours)}:${pad2(minutes)}`;
      slots.push({
        value,
        label: value,
        iso: slotDate.toISOString(),
      });
    }
  }

  return slots;
}

export function validateSchedulingSelection(
  mode: 'now' | 'scheduled',
  scheduledFor?: string,
  now: Date = new Date()
): string | null {
  if (mode === 'now') return null;

  const trimmed = scheduledFor?.trim();
  if (!trimmed) {
    return 'Selecione a data e o horário do agendamento.';
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) {
    return 'Selecione a data e o horário do agendamento.';
  }

  if (parsedMs <= now.getTime()) {
    return 'Escolha um horário futuro para o agendamento.';
  }

  return null;
}
