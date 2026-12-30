import { it, expect, describe } from 'vitest';

import { encodeEscPosTicket, normalizeTicketText } from './escpos';

describe('normalizeTicketText', () => {
  it('collapses extra blank lines and trims', () => {
    expect(normalizeTicketText('  A\n\n\nB  \n')).toBe('A\n\nB');
  });
});

describe('encodeEscPosTicket', () => {
  it('starts with ESC @ init and ends with feed + cut', () => {
    const bytes = encodeEscPosTicket('CUPOM NAO FISCAL');
    expect(Array.from(bytes.slice(0, 2))).toEqual([0x1b, 0x40]);
    expect(Array.from(bytes.slice(-4))).toEqual([0x1d, 0x56, 0x41, 0x10]);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('CUPOM NAO FISCAL');
  });
});
