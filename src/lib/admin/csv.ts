/**
 * CSV for admin exports. Pure: no I/O, so the escaping rules are unit-tested.
 *
 * - Cells that start with = + - @ (or a tab / carriage return) are prefixed with an apostrophe, so
 *   spreadsheet apps cannot run them as formulas (CSV/formula injection).
 * - Fields containing commas, quotes or line breaks are quoted; quotes are doubled.
 * - A UTF-8 byte-order mark is written first so Excel reads non-ASCII names correctly.
 * - Rows end with CRLF, the RFC 4180 line ending.
 */

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = typeof value === "string" ? value : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function buildCsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) lines.push(row.map(csvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** A download name with the tournament context and the export date (IST), e.g. tech-gamer-registrations-x-2026-12-21.csv */
export function exportFilename(context: string, isoDate: string): string {
  const safe = context
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const part = safe ? `-${safe}` : "";
  return `tech-gamer-registrations${part}-${isoDate}.csv`;
}

/** The export date in IST as YYYY-MM-DD. */
export function istDateString(now: Date = new Date()): string {
  return new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
