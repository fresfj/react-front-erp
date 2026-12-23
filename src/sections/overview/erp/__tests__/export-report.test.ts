import { it, expect, describe } from 'vitest';

import { buildCsvContent } from '../export-report';

// ----------------------------------------------------------------------

describe('export-report', () => {
  it('generates UTF-8 BOM CSV with semicolon separator and proper escaping', () => {
    const csv = buildCsvContent(
      [
        { header: 'Produto', value: (r: { name: string; total: number }) => r.name },
        { header: 'Faturamento', value: (r: { name: string; total: number }) => r.total },
      ],
      [
        { name: 'Açaí "Especial"; 500ml', total: 449.5 },
        { name: 'Copo\n300ml', total: 22 },
      ]
    );

    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('Produto;Faturamento');
    expect(lines[1]).toBe('"Açaí ""Especial""; 500ml";449.5');
    expect(lines[2]).toBe('"Copo\n300ml";22');
  });
});
