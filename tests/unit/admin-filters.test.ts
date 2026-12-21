import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildQuery,
  cleanSearch,
  istDayStartIso,
  istNextDayStartIso,
  pageOffset,
  parseAuditFilters,
  parsePage,
  parseRegistrationFilters,
  parseTournamentFilters,
  safeFilterText,
} from "../../src/lib/admin/filters";
import { PAGE_SIZE } from "../../src/lib/admin/constants";

const UUID = "3f2b1c9e-8a7d-4b6e-9c1f-2a3b4c5d6e7f";

describe("registration filters", () => {
  it("accepts a valid tournament id, format and status", () => {
    const f = parseRegistrationFilters({ tournament: UUID.toUpperCase(), format: "squad", status: "withdrawn", q: "  alpha  ", page: "3" });
    assert.deepEqual(f, { tournamentId: UUID, format: "squad", status: "withdrawn", search: "alpha", page: 3 });
  });

  it("drops anything unrecognised to a safe default instead of passing it on", () => {
    const f = parseRegistrationFilters({ tournament: "1 OR 1=1", format: "league", status: "submitted", q: "", page: "abc" });
    assert.deepEqual(f, { tournamentId: null, format: null, status: null, search: "", page: 1 });
  });

  it("does not offer statuses the RPC cannot filter by (only withdrawn passes)", () => {
    for (const s of ["submitted", "confirmed", "rejected", "registered"]) {
      assert.equal(parseRegistrationFilters({ status: s }).status, null);
    }
  });

  it("takes the first value when a parameter is repeated", () => {
    assert.equal(parseRegistrationFilters({ format: ["solo", "squad"] }).format, "solo");
  });
});

describe("tournament filters", () => {
  it("defaults to newest first and removes PostgREST filter syntax from the search text", () => {
    const f = parseTournamentFilters({ q: "cup),status.eq.live", status: "live", sort: "title", dir: "asc" });
    assert.equal(f.search, "cupstatus.eq.live");
    assert.equal(f.status, "live");
    assert.equal(f.sort, "title");
    assert.equal(f.dir, "asc");
  });

  it("rejects an unknown sort column and direction", () => {
    const f = parseTournamentFilters({ sort: "id; drop table", dir: "sideways" });
    assert.equal(f.sort, "created_at");
    assert.equal(f.dir, "desc");
  });
});

describe("audit filters", () => {
  it("accepts simple tokens and real calendar dates only", () => {
    const f = parseAuditFilters({ action: "tournament.updated", target: "tournament", from: "2026-02-28", to: "2026-02-30" });
    assert.equal(f.action, "tournament.updated");
    assert.equal(f.targetType, "tournament");
    assert.equal(f.from, "2026-02-28");
    assert.equal(f.to, null);
  });

  it("rejects action text with wildcards or spaces", () => {
    assert.equal(parseAuditFilters({ action: "a%b" }).action, "");
    assert.equal(parseAuditFilters({ target: "x y" }).targetType, "");
  });
});

describe("paging and helpers", () => {
  it("clamps the page number", () => {
    assert.equal(parsePage("0"), 1);
    assert.equal(parsePage("-4"), 1);
    assert.equal(parsePage("999999"), 10_000);
    assert.equal(pageOffset(3), 2 * PAGE_SIZE);
  });

  it("builds IST day boundaries, including the next-day exclusive bound across a month end", () => {
    assert.equal(istDayStartIso("2026-12-21"), "2026-12-21T00:00:00+05:30");
    assert.equal(istNextDayStartIso("2026-12-31"), "2027-01-01T00:00:00+05:30");
  });

  it("cleans control characters and collapses whitespace", () => {
    assert.equal(cleanSearch("  a\u0007   b  "), "a b");
    assert.equal(safeFilterText("a,b(c)*d%"), "abcd");
    // Underscores are kept, so action names with them (tournament.owner_assigned) can be searched.
    assert.equal(safeFilterText("tournament.owner_assigned"), "tournament.owner_assigned");
  });

  it("builds query strings without empty values or a page 1 marker", () => {
    assert.equal(buildQuery({ q: "x", status: null, page: 1 }), "?q=x");
    assert.equal(buildQuery({ q: "", page: 2 }), "?page=2");
    assert.equal(buildQuery({}), "");
  });
});
