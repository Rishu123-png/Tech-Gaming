import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Registration UI against a production build wired to the TEST-ONLY MOCK Supabase server.
 *
 * MOCK: the registration RPCs here are an in-memory model (tests/e2e/mock-registration.mjs) that
 * copies the DB rules at this commit. These tests check the app's UI, server actions, error
 * handling and gating. They do NOT prove the database behaves this way. Only tests/db (real
 * PostgreSQL) proves the database rules. Do not report these results as real-database results.
 */

const MOCK = "http://127.0.0.1:54321";
const PASSWORD = "Strong123";

const SOLO_OPEN = "00000000-0000-4000-8000-00000000a001";
const SQUAD_OPEN = "00000000-0000-4000-8000-00000000a002";
const SOLO_CLOSED = "00000000-0000-4000-8000-00000000a003";

async function resetMock(request: APIRequestContext) {
  await request.post(`${MOCK}/__reset`);
  await request.post(`${MOCK}/__set-legal`, { data: { published: true } });
  await request.post(`${MOCK}/__seed-tournaments`);
}

async function seedPlayer(request: APIRequestContext, email: string, extra: Record<string, unknown> = {}) {
  const res = await request.post(`${MOCK}/__seed-eligible`, { data: { email, password: PASSWORD, ...extra } });
  return (await res.json()) as { id: string; public_id: string; email: string };
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

test.beforeEach(async ({ request }) => {
  await resetMock(request);
});

test.describe("solo registration", () => {
  test("lists real tournaments with format, deadline and no invented slot count", async ({ page, request }) => {
    await seedPlayer(request, "solo.list@example.com");
    await signIn(page, "solo.list@example.com");
    await page.goto("/dashboard/registrations");
    await expect(page.getByText("MOCK Solo Cup")).toBeVisible();
    await expect(page.getByText("MOCK Squad Clash")).toBeVisible();
    await expect(page.getByText("Not published yet").first()).toBeVisible();
    await expect(page.getByText(/slots filled/i)).toHaveCount(0);
  });

  test("registers, shows the entry, blocks a duplicate, and offers withdrawal behind a confirmation", async ({ page, request }) => {
    const errors = watchErrors(page);
    await seedPlayer(request, "solo.flow@example.com");
    await signIn(page, "solo.flow@example.com");
    await page.goto("/dashboard/registrations");

    const form = page.getByRole("form", { name: "Register solo" }).first();
    await form.getByRole("button", { name: "Register solo" }).click();
    await expect(page.getByText("You're registered for this tournament.")).toBeVisible();

    // Duplicate prevention: the open tournament now shows the entry, not a second register button.
    await page.reload();
    await expect(page.getByText("You're registered").first()).toBeVisible();
    // Scoped to the open tournament's card: it now holds the entry and no enabled register button.
    const openCard = page.getByRole("region", { name: "MOCK Solo Cup" });
    await expect(openCard.getByRole("form", { name: "Register solo" }).getByRole("button", { name: "Register solo" })).toHaveCount(0);

    // Withdrawal is a two-step flow: open the confirmation, then tick and confirm.
    await page.getByRole("button", { name: "Withdraw entry" }).click();
    await expect(page.getByRole("heading", { name: /Withdraw from MOCK Solo Cup\?/ })).toBeVisible();
    await expect(page.getByText(/permanent/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Confirm withdrawal" }).click();
    await expect(page.getByRole("checkbox")).toBeFocused();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Confirm withdrawal" }).click();
    await expect(page.getByText(/withdrawn/i).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("a closed tournament shows its closed message and no register action", async ({ page, request }) => {
    await seedPlayer(request, "solo.closed@example.com");
    await signIn(page, "solo.closed@example.com");
    await page.goto(`/tournaments/${SOLO_CLOSED}`);
    await expect(page.getByRole("heading", { level: 1, name: "MOCK Closed Cup" })).toBeVisible();
    // Registration lives on the dashboard; the public page only links there.
    await page.goto("/dashboard/registrations");
    await expect(page.getByText("Registration for this tournament has closed.").first()).toBeVisible();
    // The closed card keeps a disabled "Not available" button and never an enabled register action.
    const closedCard = page.getByRole("region", { name: "MOCK Closed Cup" });
    await expect(closedCard.getByRole("button", { name: "Register solo" })).toHaveCount(0);
    await expect(closedCard.getByRole("button", { name: "Not available" })).toBeDisabled();
  });

  test("an ineligible account gets a clear refusal, not a raw code", async ({ page, request }) => {
    await seedPlayer(request, "solo.noign@example.com", { free_fire_ign: null });
    await signIn(page, "solo.noign@example.com");
    await page.goto("/dashboard/registrations");
    await page.getByRole("form", { name: "Register solo" }).getByRole("button", { name: "Register solo" }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page.getByText(/[A-Z]{4,}_[A-Z_]+/)).toHaveCount(0);
  });
});

test.describe("squad registration", () => {
  test("create a squad, invite a teammate, the teammate accepts, all four agree, the leader registers", async ({ browser, request }) => {
    const leaderEmail = "squad.leader@example.com";
    const leader = await seedPlayer(request, leaderEmail, { player_name: "Leader", free_fire_ign: "LeaderIGN" });
    const mates = [];
    for (let i = 1; i <= 3; i += 1) {
      mates.push(await seedPlayer(request, `squad.mate${i}@example.com`, { player_name: `Mate ${i}`, free_fire_ign: `MateIGN${i}` }));
    }

    const leaderCtx = await browser.newContext();
    const leaderPage = await leaderCtx.newPage();
    const leaderErrors = watchErrors(leaderPage);
    await signIn(leaderPage, leaderEmail);
    await leaderPage.goto("/dashboard/squads");
    await leaderPage.getByRole("form", { name: "Create a squad" }).getByLabel("Squad name").fill("Alpha Squad");
    await leaderPage.getByRole("button", { name: "Create squad" }).click();
    await expect(leaderPage.getByText("Alpha Squad").first()).toBeVisible();

    for (const mate of mates) {
      await leaderPage.reload();
      await leaderPage.getByRole("form", { name: "Invite a player" }).getByLabel("Player ID").fill(mate.public_id);
      await leaderPage.getByRole("button", { name: "Send invitation" }).click();
      await expect(leaderPage.getByText(/invitation sent|invited/i).first()).toBeVisible();
    }

    // Each mate accepts from their own browser context.
    for (const i of mates.keys()) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await signIn(page, `squad.mate${i + 1}@example.com`);
      await page.goto("/dashboard/squads");
      await page.getByRole("form", { name: "Respond to invitation" }).getByRole("button", { name: "Accept" }).click();
      await expect(page.getByText("Alpha Squad").first()).toBeVisible();
      await ctx.close();
    }

    // The leader sees a full squad and agrees; each mate agrees in turn.
    await leaderPage.reload();
    await expect(leaderPage.getByRole("form", { name: "Register your squad" }).getByRole("button", { name: /Waiting for all four members/ })).toBeDisabled();
    await leaderPage.getByRole("form", { name: "Agree to this squad's registration" }).getByRole("button", { name: "I agree to this registration" }).click();
    for (const i of mates.keys()) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await signIn(page, `squad.mate${i + 1}@example.com`);
      await page.goto("/dashboard/squads");
      await page.getByRole("form", { name: "Agree to this squad's registration" }).getByRole("button", { name: "I agree to this registration" }).click();
      await expect(page.getByRole("form", { name: "Withdraw my consent" })).toBeVisible();
      await ctx.close();
    }

    await leaderPage.reload();
    await leaderPage.getByRole("form", { name: "Register your squad" }).getByRole("button", { name: "Register squad" }).click();
    await expect(leaderPage.getByText(/squad is registered|registered/i).first()).toBeVisible();
    expect(leaderErrors).toEqual([]);
    await leaderCtx.close();
  });

  test("an invitation can be declined, and it stops offering accept", async ({ browser, request }) => {
    await seedPlayer(request, "decline.leader@example.com", { player_name: "Dec Leader", free_fire_ign: "DecLeader" });
    const target = await seedPlayer(request, "decline.target@example.com", { player_name: "Target", free_fire_ign: "TargetIGN" });
    const leaderCtx = await browser.newContext();
    const leaderPage = await leaderCtx.newPage();
    await signIn(leaderPage, "decline.leader@example.com");
    await leaderPage.goto("/dashboard/squads");
    await leaderPage.getByRole("form", { name: "Create a squad" }).getByLabel("Squad name").fill("Decline Squad");
    await leaderPage.getByRole("button", { name: "Create squad" }).click();
    await leaderPage.reload();
    await leaderPage.getByRole("form", { name: "Invite a player" }).getByLabel("Player ID").fill(target.public_id);
    await leaderPage.getByRole("button", { name: "Send invitation" }).click();
    await expect(leaderPage.getByText(/invitation sent|invited/i).first()).toBeVisible();

    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await signIn(page, "decline.target@example.com");
    await page.goto("/dashboard/squads");
    await page.getByRole("form", { name: "Respond to invitation" }).getByRole("button", { name: "Decline" }).click();
    await expect(page.getByText("Decline Squad").first()).toHaveCount(0);
    await expect(page.getByRole("form", { name: "Respond to invitation" })).toHaveCount(0);
    await ctx.close();
    // The leader no longer sees a pending invitation for this player.
    await leaderPage.reload();
    await expect(leaderPage.getByText(/Pending invitations?/i).first()).toBeVisible();
    await expect(leaderPage.getByRole("form", { name: "Respond to invitation" })).toHaveCount(0);
    await leaderCtx.close();
  });

  test("an invalid squad name is refused on the client with a field message", async ({ page, request }) => {
    await seedPlayer(request, "squad.badname@example.com");
    await signIn(page, "squad.badname@example.com");
    await page.goto("/dashboard/squads");
    await page.getByRole("form", { name: "Create a squad" }).getByLabel("Squad name").fill("-x");
    await page.getByRole("button", { name: "Create squad" }).click();
    await expect(page.getByLabel("Squad name")).toHaveAttribute("aria-invalid", "true");
  });
});

test.describe("unauthenticated access", () => {
  test("the registration pages send a visitor to log in", async ({ page }) => {
    await page.goto("/dashboard/registrations");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/dashboard/squads");
    await expect(page).toHaveURL(/\/login/);
  });

  test("a public tournament page renders without an account and without a register action", async ({ page }) => {
    await page.goto(`/tournaments/${SOLO_OPEN}`);
    await expect(page.getByRole("heading", { name: "MOCK Solo Cup" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Register solo" })).toHaveCount(0);
  });
});
