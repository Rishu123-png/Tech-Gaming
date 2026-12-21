import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseStandings } from "../../src/lib/leaderboard/types";

const row = { rank: 1, name: "IGN_A", matches: 3, wins: 2, kills: 14, points: 61 };

describe("standings payload parsing (Round 21)", () => {
  it("accepts a well-formed payload and keeps each field", () => {
    assert.deepEqual(parseStandings([row, { ...row, rank: 2, name: "IGN_B" }]), [row, { ...row, rank: 2, name: "IGN_B" }]);
  });

  it("an empty array is a valid empty standings table", () => {
    assert.deepEqual(parseStandings([]), []);
  });

  it("a non-array payload fails the whole load", () => {
    for (const v of [null, undefined, {}, "rows"]) assert.equal(parseStandings(v), null);
  });

  it("one malformed row fails the whole load rather than rendering a partial table", () => {
    assert.equal(parseStandings([row, { ...row, points: "61" }]), null);
    assert.equal(parseStandings([row, { ...row, name: 7 }]), null);
    assert.equal(parseStandings([row, null]), null);
  });

  it("non-finite numbers are rejected", () => {
    assert.equal(parseStandings([{ ...row, points: Number.NaN }]), null);
    assert.equal(parseStandings([{ ...row, kills: Number.POSITIVE_INFINITY }]), null);
  });

  it("extra fields from the database are dropped, so only the public columns render", () => {
    const parsed = parseStandings([{ ...row, player_id: "secret", account_id: "secret" }]);
    assert.deepEqual(Object.keys(parsed![0]).sort(), ["kills", "matches", "name", "points", "rank", "wins"]);
  });
});
