import * as XLSX from 'xlsx';

// ----------------------------------------------------------------------

export type ExportColumn<T> = {
  header: string;
  value: (row: T) => string | number;
};

function escapeCsvCell(raw: string | number): string {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? String(raw) : '0';
  }
  const str = String(raw ?? '');
  if (/[;"\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent<T>(columns: ExportColumn<T>[], rows: T[]): string {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(';');
  const dataLines = rows.map((row) =>
    columns.map((col) => escapeCsvCell(col.value(row))).join(';')
  );
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export function exportRowsToCsv<T>(
  filename: string,
  columns: ExportColumn<T>[],
  rows: T[]
): void {
  const content = buildCsvContent(columns, rows);
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportRowsToXlsx<T>(
  filename: string,
  sheetName: string,
  columns: ExportColumn<T>[],
  rows: T[]
): void {
  const mapped = rows.map((row) => {
    const obj: Record<string, string | number> = {};
    columns.forEach((col) => {
      obj[col.header] = col.value(row);
    });
    return obj;
  });

  const worksheet = XLSX.utils.json_to_sheet(mapped);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31) || 'Relatorio');
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}
