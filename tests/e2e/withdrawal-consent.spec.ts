import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";

/**
 * MOCK ONLY. Squad withdrawal consent in the browser, against a production build wired to the TEST-ONLY
 * mock Supabase server (tests/e2e/mock-supabase.mjs + mock-registration.mjs).
 *
 * The mock copies the DB rules for request_squad_withdrawal, respond_to_withdrawal_request and
 * list_my_withdrawal_requests. These results check the app's UI, server actions, error handling and
 * refresh behaviour. They are NOT real-database results. The rules themselves are proven only by the
 * real-PostgreSQL suite (tests/db/round-14-squad-withdrawal-consent.test.ts and round-15-withdrawal-contract.test.ts).
 */

const MOCK = "http://127.0.0.1:54321";
const PASSWORD = "Strong123";
const SQUAD_OPEN = "00000000-0000-4000-8000-00000000a002";
const SQUAD_TITLE = "MOCK Squad Clash";

type Member = { id: string; public_id: string; email: string };
type Squad = { leader: Member; members: Member[]; roster: Member[]; registration_id: string };

async function resetMock(request: APIRequestContext) {
  await request.post(`${MOCK}/__reset`);
  await request.post(`${MOCK}/__set-legal`, { data: { published: true } });
  await request.post(`${MOCK}/__seed-tournaments`);
}

async function seedPlayer(request: APIRequestContext, email: string, ign: string): Promise<Member> {
  const res = await request.post(`${MOCK}/__seed-eligible`, {
    data: { email, password: PASSWORD, player_name: ign, free_fire_ign: ign },
  });
  return (await res.json()) as Member;
}

/** MOCK: a squad of four, every member consented, registered in MOCK Squad Clash. The leader is first. */
async function seedSquad(request: APIRequestContext, tag: string): Promise<Squad> {
  const roster: Member[] = [];
  for (const [i, name] of ["Lead", "Two", "Three", "Four"].entries()) {
    roster.push(await seedPlayer(request, `wd.${tag}.${i}@example.com`, `${name}${tag}`.slice(0, 16)));
  }
  const res = await request.post(`${MOCK}/__seed-squad`, {
    data: { tournament_id: SQUAD_OPEN, leader_id: roster[0].id, member_ids: roster.map((m) => m.id), name: `Squad ${tag}` },
  });
  expect(res.ok()).toBeTruthy();
  const { registration_id } = (await res.json()) as { registration_id: string };
  return { leader: roster[0], members: roster.slice(1), roster, registration_id };
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

async function openAs(browser: Browser, email: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signIn(page, email);
  await page.goto("/dashboard/registrations");
  return { ctx, page };
}

/** The squad entry's own section on the registrations page (Panel ids start with "entry-"). */
const entry = (page: Page): Locator => page.locator('section[id^="entry-"]');
const decisionForm = (page: Page): Locator => entry(page).getByRole("form", { name: /Your decision on the withdrawal request/ });
const approveButton = (page: Page): Locator => decisionForm(page).getByRole("button", { name: "Approve withdrawal" });
const declineButton = (page: Page): Locator => decisionForm(page).getByRole("button", { name: "Decline withdrawal" });

async function startRequestAsLeader(page: Page) {
  await entry(page).getByRole("button", { name: "Start withdrawal request" }).click();
  await entry(page).getByRole("checkbox").check();
  await entry(page).getByRole("button", { name: "Send withdrawal request" }).click();
  await expect(page.getByText("Withdrawal request sent.")).toBeVisible();
  await page.reload();
}

async function expectSummary(page: Page, text: string) {
  await page.reload();
  await expect(entry(page).getByText(text).first()).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  await resetMock(request);
});

test.describe("MOCK: squad withdrawal consent", () => {
  test("the leader sees the four-member rule and the expiry before sending, and no direct withdraw button", async ({ page, request }) => {
    const s = await seedSquad(request, "start");
    await signIn(page, s.leader.email);
    await page.goto("/dashboard/registrations");

    await expect(entry(page).getByRole("heading", { name: "Squad withdrawal" })).toBeVisible();
    await expect(entry(page).getByRole("button", { name: "Withdraw entry" })).toHaveCount(0);
    await expect(entry(page).getByText(/needs all four registered members to approve/i).first()).toBeVisible();

    await entry(page).getByRole("button", { name: "Start withdrawal request" }).click();
    await expect(entry(page).getByText(/needs approval from all four registered members/i)).toBeVisible();
    await expect(entry(page).getByText(/This request expires/)).toBeVisible();
    await expect(entry(page).getByText(/Any member who declines cancels the request/)).toBeVisible();

    // Sending is blocked until the leader ticks the confirmation.
    await entry(page).getByRole("button", { name: "Send withdrawal request" }).click();
    await expect(entry(page).getByRole("checkbox")).toBeFocused();
    await entry(page).getByRole("checkbox").check();
    await entry(page).getByRole("button", { name: "Send withdrawal request" }).click();
    await expect(page.getByText("Withdrawal request sent.")).toBeVisible();

    await page.reload();
    await expect(entry(page).getByText("Pending").first()).toBeVisible();
    await expect(entry(page).getByText("0 of 4 members have approved")).toBeVisible();
  });

  test("all four registered members see the same request, with only their own decision controls", async ({ browser, request }) => {
    const s = await seedSquad(request, "see");
    const leader = await openAs(browser, s.leader.email);
    try {
      await startRequestAsLeader(leader.page);
      await expect(entry(leader.page).getByText("(you)")).toHaveCount(1);
      await expect(approveButton(leader.page)).toHaveCount(1);

      for (const m of s.members) {
        const { ctx, page: mp } = await openAs(browser, m.email);
        try {
          await expect(entry(mp).getByRole("heading", { name: "Withdrawal request" })).toBeVisible();
          await expect(entry(mp).getByText("Member decisions")).toBeVisible();
          // Each member sees all four Player IDs, and only their own row is marked "(you)".
          for (const p of s.roster) await expect(entry(mp).getByText(p.public_id, { exact: false }).first()).toBeVisible();
          await expect(entry(mp).getByText("(you)")).toHaveCount(1);
          await expect(approveButton(mp)).toHaveCount(1);
          await expect(declineButton(mp)).toHaveCount(1);
        } finally {
          await ctx.close();
        }
      }
    } finally {
      await leader.ctx.close();
    }
  });

  test("three approvals leave the request pending; the fourth completes the withdrawal for everyone", async ({ browser, request }) => {
    const s = await seedSquad(request, "four");
    const roster = [s.leader, ...s.members];
    const sessions = await Promise.all(roster.map((m) => openAs(browser, m.email)));
    try {
      await startRequestAsLeader(sessions[0].page);

      for (const [i, sess] of sessions.slice(0, 3).entries()) {
        await sess.page.reload();
        await approveButton(sess.page).click();
        await expect(sess.page.getByText("Your approval is recorded.")).toBeVisible();
        // Each approval is visible to the leader straight away, and the count matches on every reload.
        await expectSummary(sessions[0].page, `${i + 1} of 4 members have approved`);
      }

      // Three approvals: still pending, and the entry is still registered.
      await expectSummary(sessions[3].page, "3 of 4 members have approved");
      await expect(entry(sessions[3].page).getByText("Submitted")).toBeVisible();
      await expect(approveButton(sessions[3].page)).toHaveCount(1);

      // The fourth approval completes the withdrawal.
      await sessions[3].page.reload();
      await approveButton(sessions[3].page).click();
      await expect(decisionForm(sessions[3].page).getByText(/All four members approved\./)).toBeVisible();
      await sessions[3].page.reload();
      await expect(entry(sessions[3].page).getByText("Withdrawn").first()).toBeVisible();
      await expect(entry(sessions[3].page).getByText("Completed").first()).toBeVisible();

      // The leader, and a member who approved earlier, see the same final state after reload.
      for (const sess of [sessions[0], sessions[1]]) {
        await sess.page.reload();
        await expect(entry(sess.page).getByText("Withdrawn").first()).toBeVisible();
        await expect(entry(sess.page).getByText("Completed").first()).toBeVisible();
        await expect(approveButton(sess.page)).toHaveCount(0);
        await expect(entry(sess.page).getByRole("button", { name: "Start withdrawal request" })).toHaveCount(0);
      }
    } finally {
      await Promise.all(sessions.map((s) => s.ctx.close()));
    }
  });

  test("one decline cancels the request for everyone, and the leader may start a new one", async ({ browser, request }) => {
    const s = await seedSquad(request, "decl");
    const roster = [s.leader, ...s.members];
    const sessions = await Promise.all(roster.map((m) => openAs(browser, m.email)));
    try {
      await startRequestAsLeader(sessions[0].page);
      await sessions[1].page.reload();
      await approveButton(sessions[1].page).click();
      await expect(sessions[1].page.getByText("Your approval is recorded.")).toBeVisible();

      await sessions[2].page.reload();
      await declineButton(sessions[2].page).click();
      await expect(sessions[2].page.getByText("You declined.")).toBeVisible();

      await expectSummary(sessions[0].page, "A member declined, so the request is cancelled");
      await expect(entry(sessions[0].page).getByText("Cancelled").first()).toBeVisible();
      await expect(entry(sessions[0].page).getByText("Submitted")).toBeVisible();
      await expect(approveButton(sessions[3].page).or(declineButton(sessions[3].page))).toHaveCount(0);

      // A cancelled request is not open, so the leader can start a fresh one.
      await sessions[0].page.reload();
      await expect(entry(sessions[0].page).getByRole("button", { name: "Start withdrawal request" })).toBeVisible();
    } finally {
      await Promise.all(sessions.map((s) => s.ctx.close()));
    }
  });

  test("a member who has answered cannot answer again, and the buttons are gone after a reload", async ({ browser, request }) => {
    const s = await seedSquad(request, "dup");
    const leader = await openAs(browser, s.leader.email);
    const m = await openAs(browser, s.members[0].email);
    try {
      await startRequestAsLeader(leader.page);
      await m.page.reload();
      await approveButton(m.page).click();
      await expect(m.page.getByText("Your approval is recorded.")).toBeVisible();
      // Straight after the answer the buttons are gone; after a reload they stay gone, and the recorded answer is shown.
      await expect(approveButton(m.page)).toHaveCount(0);
      await m.page.reload();
      await expect(approveButton(m.page)).toHaveCount(0);
      await expect(declineButton(m.page)).toHaveCount(0);
      await expect(entry(m.page).getByText("You approved this request.")).toBeVisible();
    } finally {
      await leader.ctx.close();
      await m.ctx.close();
    }
  });

  test("a player who is not in the squad sees no withdrawal request and no decision controls", async ({ browser, request }) => {
    const s = await seedSquad(request, "out");
    const outsider = await seedPlayer(request, "wd.outsider@example.com", "Outsider");
    const leader = await openAs(browser, s.leader.email);
    const out = await openAs(browser, outsider.email);
    try {
      await startRequestAsLeader(leader.page);
      await out.page.reload();
      await expect(out.page.getByRole("heading", { name: "Withdrawal request" })).toHaveCount(0);
      await expect(out.page.getByRole("form", { name: /Your decision on the withdrawal request/ })).toHaveCount(0);
      await expect(out.page.getByText("Squad withdrawal")).toHaveCount(0);
      await expect(out.page.getByText(SQUAD_TITLE).first()).toBeVisible();
    } finally {
      await leader.ctx.close();
      await out.ctx.close();
    }
  });

  test("an expired request shows as expired, offers no decision, and a stale approval is refused clearly", async ({ browser, request }) => {
    const s = await seedSquad(request, "exp");
    const leader = await openAs(browser, s.leader.email);
    const m = await openAs(browser, s.members[0].email);
    try {
      await startRequestAsLeader(leader.page);
      // The member's page is loaded before expiry, so it still offers Approve.
      await m.page.reload();
      await expect(approveButton(m.page)).toHaveCount(1);

      await request.post(`${MOCK}/__expire-withdrawals`);

      await approveButton(m.page).click();
      await expect(m.page.getByText(/This withdrawal request has expired/)).toBeVisible();

      await m.page.reload();
      await expect(entry(m.page).getByText("Expired").first()).toBeVisible();
      await expect(decisionForm(m.page)).toHaveCount(0);

      // The leader sees it as expired and may start a new request. The database closes the old one.
      await leader.page.reload();
      await expect(entry(leader.page).getByText("Expired").first()).toBeVisible();
      await expect(entry(leader.page).getByRole("button", { name: "Start withdrawal request" })).toBeVisible();
      await startRequestAsLeader(leader.page);
      await expect(entry(leader.page).getByText("0 of 4 members have approved")).toBeVisible();
    } finally {
      await leader.ctx.close();
      await m.ctx.close();
    }
  });

  test("a dropped connection shows the generic message and leaves the decision available to retry", async ({ browser, request }) => {
    const s = await seedSquad(request, "net");
    const leader = await openAs(browser, s.leader.email);
    const m = await openAs(browser, s.members[0].email);
    try {
      await startRequestAsLeader(leader.page);
      await m.page.reload();
      await request.post(`${MOCK}/__fail-next-rpc`, { data: { name: "respond_to_withdrawal_request" } });
      await approveButton(m.page).click();
      await expect(m.page.getByText("Something went wrong. Please try again.")).toBeVisible();
      await expect(approveButton(m.page)).toBeEnabled();
      await approveButton(m.page).click();
      await expect(m.page.getByText("Your approval is recorded.")).toBeVisible();
    } finally {
      await leader.ctx.close();
      await m.ctx.close();
    }
  });

  test("solo withdrawal is unchanged: a solo entry still withdraws through the confirmation step", async ({ page, request }) => {
    await seedPlayer(request, "wd.solo@example.com", "SoloWd");
    await signIn(page, "wd.solo@example.com");
    await page.goto("/dashboard/registrations");
    await page.getByRole("form", { name: "Register solo" }).first().getByRole("button", { name: "Register solo" }).click();
    await expect(page.getByText("You're registered for this tournament.")).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Withdraw entry" }).click();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Confirm withdrawal" }).click();
    // The outcome is checked on the entry itself. The solo success notice is not asserted: the existing solo flow
    // unmounts its form after the refresh (a pre-existing behaviour, reported separately and not changed here).
    await expect(page.locator('section[id^="entry-"]').getByText("Withdrawn").first()).toBeVisible();
    // A solo entry never shows the squad consent panel.
    await expect(page.getByRole("heading", { name: "Squad withdrawal" })).toHaveCount(0);
  });
});
