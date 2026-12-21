import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  START_BLOCK_MESSAGE,
  callerDecision,
  decisionCounts,
  displayStatus,
  expiryPreview,
  hasOpenRequest,
  parseWithdrawalRequests,
  requestSummary,
  respondOutcomeMessage,
  showDecisionButtons,
  startBlock,
  WITHDRAWAL_PREVIEW_HOURS,
} from "@/lib/registration/withdrawal";
import { registrationErrorMessage, GENERIC_REGISTRATION_ERROR } from "@/lib/registration/errors";
import type { WithdrawalRequest } from "@/lib/registration/types";

const NOW = new Date("2027-01-01T12:00:00Z");
const HOUR = 60 * 60 * 1000;

function request(overrides: Partial<WithdrawalRequest> = {}): WithdrawalRequest {
  return {
    request_id: "r1",
    registration_id: "reg1",
    tournament_id: "t1",
    team_id: "team1",
    team_name: "Alpha",
    tournament_title: "MOCK Squad Clash",
    status: "pending",
    created_at: new Date(NOW.getTime() - HOUR).toISOString(),
    expires_at: new Date(NOW.getTime() + 71 * HOUR).toISOString(),
    is_leader: true,
    can_respond: true,
    decisions: [
      { public_id: "TG-000001", decision: null },
      { public_id: "TG-000002", decision: null },
      { public_id: "TG-000003", decision: null },
      { public_id: "TG-000004", decision: null },
    ],
    ...overrides,
  };
}

describe("Round 15: parsing list_my_withdrawal_requests output", () => {
  it("accepts the shape the database returns, including null decisions", () => {
    const parsed = parseWithdrawalRequests([request()]);
    assert.equal(parsed.ok, true);
    if (parsed.ok) assert.equal(parsed.data[0].decisions.length, 4);
  });

  it("treats a null result as an empty list, not an error", () => {
    assert.deepEqual(parseWithdrawalRequests(null), { ok: true, data: [] });
  });

  it("rejects a malformed row, so the page shows an error rather than guessing", () => {
    assert.equal(parseWithdrawalRequests([{ request_id: "r1" }]).ok, false);
    assert.equal(parseWithdrawalRequests([request({ status: "archived" as never })]).ok, false);
    assert.equal(parseWithdrawalRequests("not a list").ok, false);
  });

  it("treats a missing can_respond as no, so buttons fail closed", () => {
    const raw = { ...request(), can_respond: null };
    const parsed = parseWithdrawalRequests([raw]);
    assert.equal(parsed.ok && parsed.data[0].can_respond, false);
  });
});

describe("Round 15: expiry preview", () => {
  it("is 72 hours from now when the deadline is further away", () => {
    const deadline = new Date(NOW.getTime() + 30 * 24 * HOUR).toISOString();
    assert.equal(expiryPreview(deadline, NOW)?.getTime(), NOW.getTime() + WITHDRAWAL_PREVIEW_HOURS * HOUR);
  });

  it("is capped at the registration deadline when that comes sooner", () => {
    const deadline = new Date(NOW.getTime() + 5 * HOUR).toISOString();
    assert.equal(expiryPreview(deadline, NOW)?.getTime(), NOW.getTime() + 5 * HOUR);
  });

  it("is unknown when there is no deadline or it cannot be read", () => {
    assert.equal(expiryPreview(null, NOW), null);
    assert.equal(expiryPreview("not a date", NOW), null);
  });
});

describe("Round 15: request status and member progress", () => {
  it("shows an open request past its expiry as expired, even before the database closes it", () => {
    const past = request({ expires_at: new Date(NOW.getTime() - 1000).toISOString() });
    assert.equal(displayStatus(past, NOW), "expired");
    assert.equal(displayStatus(request(), NOW), "pending");
  });

  it("keeps terminal states as the database reports them", () => {
    for (const status of ["completed", "cancelled", "expired"] as const) {
      assert.equal(displayStatus(request({ status }), NOW), status);
    }
  });

  it("counts approvals, declines and awaiting members", () => {
    const r = request({
      decisions: [
        { public_id: "TG-000001", decision: "approve" },
        { public_id: "TG-000002", decision: "approve" },
        { public_id: "TG-000003", decision: null },
        { public_id: "TG-000004", decision: "decline" },
      ],
    });
    assert.deepEqual(decisionCounts(r), { approved: 2, declined: 1, awaiting: 1, total: 4 });
  });

  it("reports only the caller's own decision, by Player ID", () => {
    const r = request({ decisions: [{ public_id: "TG-000001", decision: "approve" }, { public_id: "TG-000002", decision: null }] });
    assert.equal(callerDecision(r, "TG-000001"), "approve");
    assert.equal(callerDecision(r, "TG-000002"), null);
    assert.equal(callerDecision(r, "TG-999999"), null);
    assert.equal(callerDecision(r, null), null);
  });

  it("shows decision buttons only when the database allows it, the request is pending, and the caller is undecided", () => {
    assert.equal(showDecisionButtons(request(), NOW, "TG-000001"), true);
    assert.equal(showDecisionButtons(request({ can_respond: false }), NOW, "TG-000001"), false);
    assert.equal(showDecisionButtons(request(), NOW, null), false, "an unknown caller sees no buttons");
    const decided = request({ decisions: [{ public_id: "TG-000001", decision: "approve" }] });
    assert.equal(showDecisionButtons(decided, NOW, "TG-000001"), false, "a decided member sees no buttons");
    const expired = request({ expires_at: new Date(NOW.getTime() - 1).toISOString() });
    assert.equal(showDecisionButtons(expired, NOW, "TG-000001"), false, "an expired request has no buttons");
  });

  it("detects an open request only while it is pending and unexpired", () => {
    assert.equal(hasOpenRequest([request()], NOW), true);
    assert.equal(hasOpenRequest([request({ status: "cancelled" })], NOW), false);
    assert.equal(hasOpenRequest([request({ expires_at: new Date(NOW.getTime() - 1).toISOString() })], NOW), false);
  });

  it("states the progress in plain words, and that all four must approve", () => {
    const text = requestSummary(request(), NOW);
    assert.match(text, /0 of 4 members have approved/);
    assert.match(text, /One decline cancels/);
    assert.match(requestSummary(request({ status: "completed" }), NOW), /withdrawn/);
    assert.match(requestSummary(request({ status: "cancelled" }), NOW), /stays registered/);
  });
});

describe("Round 15: when the leader may start a request (visibility only)", () => {
  const base = {
    isLeader: true,
    entryStatus: "submitted",
    tournamentStatus: "upcoming",
    registrationDeadline: new Date(NOW.getTime() + 7 * 24 * HOUR).toISOString(),
    requests: [] as WithdrawalRequest[],
    now: NOW,
  };

  it("offers a request to the leader of an open squad entry", () => {
    assert.equal(startBlock(base), null);
  });

  it("does not offer a request to other members", () => {
    assert.equal(startBlock({ ...base, isLeader: false }), "not-leader");
  });

  it("does not offer a request once withdrawn, after the deadline, or when a request is open", () => {
    assert.equal(startBlock({ ...base, entryStatus: "withdrawn" }), "withdrawn");
    assert.equal(startBlock({ ...base, now: new Date(base.registrationDeadline) }), "closed");
    assert.equal(startBlock({ ...base, tournamentStatus: "live" }), "closed");
    assert.equal(startBlock({ ...base, registrationDeadline: null }), "closed");
    assert.equal(startBlock({ ...base, requests: [request()] }), "open-request");
  });

  it("offers a new request after the previous one expired", () => {
    const old = request({ expires_at: new Date(NOW.getTime() - 1).toISOString() });
    assert.equal(startBlock({ ...base, requests: [old] }), null);
  });

  it("has explanatory copy for every block", () => {
    for (const key of ["not-leader", "withdrawn", "closed", "open-request"] as const) {
      assert.ok(START_BLOCK_MESSAGE[key].length > 20);
    }
  });
});

describe("Round 15: outcome and error copy", () => {
  it("uses the database outcome for the success message", () => {
    assert.match(respondOutcomeMessage("completed"), /withdrawn/);
    assert.match(respondOutcomeMessage("cancelled"), /stays registered/);
    assert.match(respondOutcomeMessage("pending"), /completes only when all four/);
    assert.match(respondOutcomeMessage(null), /recorded/);
  });

  it("maps every withdrawal-consent code to a player-facing message", () => {
    for (const code of [
      "WITHDRAWAL_REQUEST_NOT_FOUND",
      "WITHDRAWAL_REQUEST_EXPIRED",
      "WITHDRAWAL_REQUEST_CLOSED",
      "WITHDRAWAL_ALREADY_DECIDED",
      "WITHDRAWAL_REQUEST_PENDING",
      "SQUAD_WITHDRAWAL_REQUIRES_CONSENT",
    ]) {
      const message = registrationErrorMessage(code);
      assert.notEqual(message, GENERIC_REGISTRATION_ERROR, `${code} needs its own message`);
      assert.doesNotMatch(message, /^[A-Z_]+$/, `${code} must not show a raw code`);
    }
  });
});
