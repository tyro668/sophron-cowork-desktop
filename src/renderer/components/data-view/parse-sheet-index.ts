// A pasted sign, exponent or decimal must not silently select a different sheet.
// The controlled input falls back to the first sheet when cleared.
export function parseSheetIndex(raw: string): number | null {
  if (!/^\d*$/.test(raw)) return null;
  const index = Number(raw);
  return Number.isSafeInteger(index) ? Math.max(1, index) : null;
}
