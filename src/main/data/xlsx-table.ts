import * as XLSX from '../utils/xlsx';

// DuckDB's JSON reader stringifies wide integers and decimals. Only convert
// known numeric columns and stay within Excel's 15 significant digit limit.
function excelCell(value: unknown, storageType: string | undefined): unknown {
  if (
    typeof value !== 'string' ||
    !storageType ||
    !/^(?:U?(?:BIGINT|HUGEINT)|DECIMAL\b)/i.test(storageType)
  )
    return value ?? null;
  if (!/^-?\d+(?:\.\d+)?$/.test(value)) return value;
  const digits = value.replace(/^-?0*/, '').replace('.', '').replace(/^0+/, '');
  return digits.length <= 15 ? Number(value) : value;
}

export function createWorkbook(columns: string[], types: (string | undefined)[]) {
  const sheet = XLSX.utils.aoa_to_sheet([columns]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'data');
  return {
    append(rows: unknown[][]) {
      XLSX.utils.sheet_add_aoa(
        sheet,
        rows.map((row) => row.map((v, i) => excelCell(v, types[i]))),
        { origin: -1 }
      );
    },
    finish(): Buffer {
      return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    },
  };
}
