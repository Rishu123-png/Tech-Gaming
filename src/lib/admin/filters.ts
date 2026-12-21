/**
 * Parses admin list filters from URL search params. Pure: no I/O, so the rules are unit-tested.
 * Anything unrecognised is dropped to a safe default rather than passed to the database.
 */
import {
  PAGE_SIZE,
  TOURNAMENT_FORMATS,
  TOURNAMENT_SORT_COLUMNS,
  TOURNAMENT_STATUSES,
  type TournamentFormat,
  type TournamentSortColumn,
  type TournamentStatus,
} from "./constants";

export type SearchParams = Record<string, string | string[] | undefined>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TOKEN = /^[A-Za-z0-9._-]+$/;

export function firstParam(params: SearchParams, key: string): string {
  const v = params[key];
  const raw = Array.isArray(v) ? v[0] : v;
  return typeof raw === "string" ? raw.trim() : "";
}

/** Free text: letters, digits, spaces and a few punctuation marks. Control characters are removed. */
export function cleanSearch(raw: string, max = 80): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Strips characters that have meaning in PostgREST filter syntax (commas, parentheses, wildcards, quotes). */
export function safeFilterText(raw: string, max = 80): string {
  // Underscore is kept: it is only a single-character LIKE wildcard, so it can widen a match but cannot inject.
  // Stripping it made action names such as tournament.owner_assigned unsearchable.
  return cleanSearch(raw, max).replace(/[,()*%\\"'`]/g, "");
}

export function parsePage(raw: string): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, 10_000);
}

export function pageOffset(page: number, size = PAGE_SIZE): number {
  return (page - 1) * size;
}

export interface RegistrationFilters {
  tournamentId: string | null;
  format: TournamentFormat | null;
  /** Only "withdrawn" today: see RPC_REGISTRATION_STATUS_FILTERS. */
  status: "withdrawn" | null;
  search: string;
  page: number;
}

export function parseRegistrationFilters(params: SearchParams): RegistrationFilters {
  const tournament = firstParam(params, "tournament");
  const format = firstParam(params, "format");
  const status = firstParam(params, "status");
  return {
    tournamentId: UUID.test(tournament) ? tournament.toLowerCase() : null,
    format: (TOURNAMENT_FORMATS as readonly string[]).includes(format) ? (format as TournamentFormat) : null,
    status: status === "withdrawn" ? "withdrawn" : null,
    search: cleanSearch(firstParam(params, "q")),
    page: parsePage(firstParam(params, "page")),
  };
}

export interface TournamentFilters {
  search: string;
  status: TournamentStatus | null;
  format: TournamentFormat | null;
  sort: TournamentSortColumn;
  dir: "asc" | "desc";
  page: number;
}

export function parseTournamentFilters(params: SearchParams): TournamentFilters {
  const status = firstParam(params, "status");
  const format = firstParam(params, "format");
  const sort = firstParam(params, "sort");
  const dir = firstParam(params, "dir");
  return {
    search: safeFilterText(firstParam(params, "q")),
    status: (TOURNAMENT_STATUSES as readonly string[]).includes(status) ? (status as TournamentStatus) : null,
    format: (TOURNAMENT_FORMATS as readonly string[]).includes(format) ? (format as TournamentFormat) : null,
    sort: (TOURNAMENT_SORT_COLUMNS as readonly string[]).includes(sort) ? (sort as TournamentSortColumn) : "created_at",
    dir: dir === "asc" ? "asc" : "desc",
    page: parsePage(firstParam(params, "page")),
  };
}

export interface AuditFilters {
  action: string;
  targetType: string;
  from: string | null;
  to: string | null;
  page: number;
}

export function parseAuditFilters(params: SearchParams): AuditFilters {
  const action = firstParam(params, "action");
  const targetType = firstParam(params, "target");
  const from = firstParam(params, "from");
  const to = firstParam(params, "to");
  return {
    action: TOKEN.test(action) ? action.slice(0, 100) : "",
    targetType: TOKEN.test(targetType) ? targetType.slice(0, 80) : "",
    from: ISO_DATE.test(from) && isRealDate(from) ? from : null,
    to: ISO_DATE.test(to) && isRealDate(to) ? to : null,
    page: parsePage(firstParam(params, "page")),
  };
}

function isRealDate(iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Start of an IST calendar day, as an ISO timestamp with offset. */
export function istDayStartIso(isoDate: string): string {
  return `${isoDate}T00:00:00+05:30`;
}

/** Start of the IST day after `isoDate` (exclusive upper bound for a date range). */
export function istNextDayStartIso(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const iso = next.toISOString().slice(0, 10);
  return `${iso}T00:00:00+05:30`;
}

/** Builds a query string for a list page, keeping the given filters and replacing the page. */
export function buildQuery(params: Record<string, string | number | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "" || value === 1 && key === "page") continue;
    sp.set(key, String(value));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}
