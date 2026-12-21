import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildCsv, csvCell, exportFilename, istDateString } from "../../src/lib/admin/csv";

describe("csvCell", () => {
  it("writes plain values unchanged and empty for null/undefined", () => {
    assert.equal(csvCell("Rishi"), "Rishi");
    assert.equal(csvCell(42), "42");
    assert.equal(csvCell(null), "");
    assert.equal(csvCell(undefined), "");
  });

  it("quotes fields with commas, quotes or line breaks and doubles inner quotes", () => {
    assert.equal(csvCell("a,b"), '"a,b"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell("line1\nline2"), '"line1\nline2"');
    assert.equal(csvCell("x\r\ny"), '"x\r\ny"');
  });

  it("neutralises spreadsheet formula injection with a leading apostrophe", () => {
    assert.equal(csvCell("=HYPERLINK(\"http://evil\")"), "\"'=HYPERLINK(\"\"http://evil\"\")\"");
    assert.equal(csvCell("+1+1"), "'+1+1");
    assert.equal(csvCell("-2"), "'-2");
    assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
    assert.equal(csvCell("\tcmd"), "'\tcmd");
  });

  it("does not alter values that merely contain formula characters mid-string", () => {
    assert.equal(csvCell("Team A-B"), "Team A-B");
    assert.equal(csvCell("50=50"), "50=50");
  });
});

describe("buildCsv", () => {
  it("starts with a UTF-8 BOM, uses CRLF line endings and ends with a line break", () => {
    const out = buildCsv(["A", "B"], [["1", "2"], ["x", null]]);
    assert.equal(out.charCodeAt(0), 0xfeff);
    assert.equal(out, "\uFEFFA,B\r\n1,2\r\nx,\r\n");
  });

  it("writes headers only when there are no rows", () => {
    assert.equal(buildCsv(["Only"], []), "\uFEFFOnly\r\n");
  });
});

describe("exportFilename", () => {
  it("builds a safe name from the tournament context and the date", () => {
    assert.equal(exportFilename("summer-cup-solo", "2026-12-21"), "tech-gamer-registrations-summer-cup-solo-2026-12-21.csv");
  });

  it("sanitises unsafe characters and falls back when the context is empty", () => {
    assert.equal(exportFilename("../../Evil Name!!", "2026-12-21"), "tech-gamer-registrations-evil-name-2026-12-21.csv");
    assert.equal(exportFilename("", "2026-12-21"), "tech-gamer-registrations-2026-12-21.csv");
  });
});

describe("istDateString", () => {
  it("returns the IST calendar date, which is ahead of UTC after 18:30 UTC", () => {
    assert.equal(istDateString(new Date("2026-12-21T18:29:00Z")), "2026-12-21");
    assert.equal(istDateString(new Date("2026-12-21T18:31:00Z")), "2026-12-22");
  });
});
