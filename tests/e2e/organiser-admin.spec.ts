import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";

/**
 * MOCK ONLY. Milestone 5 Phase 3 role flows in the browser: Master Admin organiser management, the organiser area,
 * and the player boundaries. These run against a production build wired to the TEST-ONLY in-memory mock
 * (tests/e2e/mock-supabase.mjs + mock-organiser.mjs + mock-admin.mjs).
 *
 * They prove the app's wiring: routing per role, the access gates, the server actions, and what each role can see.
 * They do NOT prove the database rules. The rules (role guard, single Master Admin, owner trigger, RLS, RPC grants,
 * cross-organiser denial, legacy assignment) are proven only by the real-PostgreSQL suite, tests/db/m5-phase3-roles.test.ts.
 */

const MOCK = "http://127.0.0.1:54321";
const PASSWORD = "Strong123";
const ADMIN_EMAIL = "mock.admin@example.com";
const ORG_A_EMAIL = "mock.org.a@example.com";
const ORG_B_EMAIL = "mock.org.b@example.com";
const PLAYER_EMAIL = "mock.player@example.com";
const CANDIDATE_EMAIL = "mock.candidate@example.com";

async function resetMock(request: APIRequestContext) {
  await request.post(`${MOCK}/__reset`);
  await request.post(`${MOCK}/__set-legal`, { data: { published: true } });
  await request.post(`${MOCK}/__seed-tournaments`);
}

async function seedUser(request: APIRequestContext, email: string, role: "admin" | "organiser" | "player", name: string) {
  const res = await request.post(`${MOCK}/__seed-eligible`, {
    data: { email, password: PASSWORD, player_name: name, free_fire_ign: name, role },
  });
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as { id: string; public_id: string; email: string };
}

async function seedOwnedTournament(request: APIRequestContext, organiserProfileId: string, title: string, slug: string) {
  const res = await request.post(`${MOCK}/__seed-owned-tournament`, {
    data: { organiser_profile_id: organiserProfileId, title, slug, format: "solo", status: "upcoming" },
  });
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as { id: string; organiser_id: string };
}

/** Signs a fresh, isolated browser context in through the real login form. Returns the page and its context. */
async function signInIn(browser: Browser, email: string, landing: RegExp): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(landing);
  return { page, context };
}

// The Master Admin's Player ID, captured per test (tests in this file run one at a time against the mock).
let adminPublicId = "";

test.beforeEach(async ({ request }) => {
  await resetMock(request);
  adminPublicId = (await seedUser(request, ADMIN_EMAIL, "admin", "Mock Admin")).public_id;
});

test.describe("Master Admin organiser management (MOCK)", () => {
  test("admin login routes to /admin, and the Organisers page is linked from the admin nav", async ({ browser }) => {
    const { page, context } = await signInIn(browser, ADMIN_EMAIL, /\/admin/);
    await expect(page.getByRole("link", { name: "Organisers" }).first()).toBeVisible();
    await page.getByRole("link", { name: "Organisers" }).first().click();
    await expect(page).toHaveURL(/\/admin\/organisers/);
    await expect(page.getByRole("heading", { name: "Organisers", level: 1 })).toBeVisible();
    await context.close();
  });

  test("the Master Admin approves an eligible player as an organiser, and the organiser appears as Active", async ({ browser, request }) => {
    const candidate = await seedUser(request, CANDIDATE_EMAIL, "player", "Candidate Player");
    const { page, context } = await signInIn(browser, ADMIN_EMAIL, /\/admin/);
    await page.goto("/admin/organisers");
    await page.locator("input[name=public_id]").fill(candidate.public_id);
    await page.locator("input[name=display_name]").fill("Candidate Esports");
    await page.getByRole("button", { name: "Approve organiser" }).click();
    await expect(page.getByText("Organiser approved. They can now sign in and manage their own tournaments.")).toBeVisible();
    const row = page.locator("tr").filter({ hasText: "Candidate Esports" });
    await expect(row).toContainText("Active");
    await expect(row).toContainText(candidate.public_id);
    await context.close();
  });

  test("the Master Admin suspends, reinstates and removes an organiser, each with a visible result", async ({ browser, request }) => {
    await seedUser(request, ORG_A_EMAIL, "organiser", "Org Alpha");
    const { page, context } = await signInIn(browser, ADMIN_EMAIL, /\/admin/);
    await page.goto("/admin/organisers");
    const row = page.locator("tr").filter({ hasText: "Org Alpha" });

    await row.getByRole("button", { name: "Suspend" }).click();
    await expect(page.getByText("Organiser suspended. They can no longer change tournaments.")).toBeVisible();
    await expect(page.locator("tr").filter({ hasText: "Org Alpha" })).toContainText("Suspended");

    await page.locator("tr").filter({ hasText: "Org Alpha" }).getByRole("button", { name: "Reinstate" }).click();
    await expect(page.getByText("Organiser reinstated.")).toBeVisible();
    await expect(page.locator("tr").filter({ hasText: "Org Alpha" })).toContainText("Active");

    await page.locator("tr").filter({ hasText: "Org Alpha" }).getByRole("button", { name: "Remove access" }).click();
    await expect(page.getByText(/Organiser access removed\./)).toBeVisible();
    await expect(page.locator("tr").filter({ hasText: "Org Alpha" })).toContainText("Removed");
    await context.close();
  });

  test("the Master Admin cannot approve their own account as an organiser, and nothing changes", async ({ browser }) => {
    const { page, context } = await signInIn(browser, ADMIN_EMAIL, /\/admin/);
    await page.goto("/admin/organisers");
    await page.locator("input[name=public_id]").fill(adminPublicId);
    await page.locator("input[name=display_name]").fill("Self Organiser");
    await page.getByRole("button", { name: "Approve organiser" }).click();
    await expect(page.getByText("You already have a Master Admin organiser identity.")).toBeVisible();
    await expect(page.locator("tr").filter({ hasText: "Self Organiser" })).toHaveCount(0);
    await context.close();
  });

  test("legacy tournaments are listed for review, and assigning one needs an explicit owner confirmation", async ({ browser, request }) => {
    await seedUser(request, ORG_A_EMAIL, "organiser", "Org Alpha");
    const { page, context } = await signInIn(browser, ADMIN_EMAIL, /\/admin/);
    await page.goto("/admin/organisers");
    const legacy = page.locator("#legacy-owners");
    await expect(legacy.getByText("Tournaments without an owner")).toBeVisible();
    const item = legacy.locator("li").filter({ hasText: "MOCK Solo Cup" });
    await expect(item).toBeVisible();
    await expect(item.locator("input[name=confirm_owner]")).toHaveAttribute("required", "");

    // The owner must be chosen and confirmed. The confirmation is required by the form.
    await item.locator("select[name=organiser_id]").selectOption({ label: "Org Alpha" });
    await item.getByRole("button", { name: "Assign owner" }).click();
    await expect(page).toHaveURL(/\/admin\/organisers$/); // the form did not submit: the confirmation box is empty
    await expect(page.getByText(/Owner assigned\./)).toHaveCount(0);

    await item.locator("input[name=confirm_owner]").check();
    await item.getByRole("button", { name: "Assign owner" }).click();
    await expect(page.getByText(/Owner assigned\./)).toBeVisible();
    await expect(legacy.locator("li").filter({ hasText: "MOCK Solo Cup" })).toHaveCount(0);

    await page.goto("/admin/audit?action=tournament.owner_assigned");
    await expect(page.getByText("tournament.owner_assigned").first()).toBeVisible();
    await context.close();
  });
});

test.describe("Organiser area (MOCK)", () => {
  test("organiser login routes to /organiser and lists only their own tournaments", async ({ browser, request }) => {
    const orgA = await seedUser(request, ORG_A_EMAIL, "organiser", "Org Alpha");
    const orgB = await seedUser(request, ORG_B_EMAIL, "organiser", "Org Bravo");
    await seedOwnedTournament(request, orgA.id, "Alpha Owned Cup", "alpha-owned-cup");
    await seedOwnedTournament(request, orgB.id, "Bravo Private Cup", "bravo-private-cup");

    const { page, context } = await signInIn(browser, ORG_A_EMAIL, /\/organiser$/);
    await expect(page.getByRole("heading", { name: "My tournaments" })).toBeVisible();
    await expect(page.getByText("Alpha Owned Cup")).toBeVisible();
    await expect(page.getByText("Bravo Private Cup")).toHaveCount(0);
    await expect(page.getByText("MOCK Solo Cup")).toHaveCount(0); // legacy, unowned: not an organiser's
    await context.close();
  });

  test("an organiser creates a tournament; it is saved under their own organiser identity and opens its detail page", async ({ browser, request }) => {
    await seedUser(request, ORG_A_EMAIL, "organiser", "Org Alpha");
    const { page, context } = await signInIn(browser, ORG_A_EMAIL, /\/organiser$/);
    await page.goto("/organiser/tournaments/new");
    await page.locator("input[name=title]").fill("Alpha Created Cup");
    await page.locator("input[name=slug]").fill("alpha-created-cup");
    await page.locator("select[name=format]").selectOption("solo");
    await page.locator("select[name=status]").selectOption("upcoming");
    await page.locator("input[name=registration_deadline]").fill("2027-01-05T18:00");
    await page.locator("input[name=starts_at]").fill("2027-01-10T10:00");
    await page.locator("input[name=ends_at]").fill("2027-01-12T10:00");
    await page.getByRole("button", { name: "Create tournament" }).click();
    await expect(page).toHaveURL(/\/organiser\/tournaments\/[0-9a-f-]{36}\?created=1/);
    await expect(page.getByRole("heading", { name: "Alpha Created Cup" })).toBeVisible();

    await page.goto("/organiser");
    await expect(page.getByText("Alpha Created Cup")).toBeVisible();
    await context.close();
  });

  test("an organiser sees the registrations for their own tournament", async ({ browser, request }) => {
    const orgA = await seedUser(request, ORG_A_EMAIL, "organiser", "Org Alpha");
    const owned = await seedOwnedTournament(request, orgA.id, "Alpha Entries Cup", "alpha-entries-cup");
    await seedUser(request, PLAYER_EMAIL, "player", "Registrant One");

    // The player registers through the real player flow (M4), then the organiser looks at the entry.
    const player = await signInIn(browser, PLAYER_EMAIL, /\/dashboard/);
    await player.page.goto("/dashboard/registrations");
    const card = player.page.getByRole("region", { name: "Alpha Entries Cup" });
    await card.getByRole("form", { name: "Register solo" }).getByRole("button", { name: "Register solo" }).click();
    await expect(player.page.getByText("You're registered for this tournament.")).toBeVisible();
    await player.context.close();

    const { page, context } = await signInIn(browser, ORG_A_EMAIL, /\/organiser$/);
    await page.goto(`/organiser/tournaments/${owned.id}`);
    const panel = page.locator("#registrations");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("Registrant One");
    await context.close();
  });

  test("an organiser cannot open another organiser's tournament, and cannot reach the admin area", async ({ browser, request }) => {
    const orgA = await seedUser(request, ORG_A_EMAIL, "organiser", "Org Alpha");
    const orgB = await seedUser(request, ORG_B_EMAIL, "organiser", "Org Bravo");
    const bravo = await seedOwnedTournament(request, orgB.id, "Bravo Hidden Cup", "bravo-hidden-cup");
    await seedOwnedTournament(request, orgA.id, "Alpha Visible Cup", "alpha-visible-cup");

    const { page, context } = await signInIn(browser, ORG_A_EMAIL, /\/organiser$/);
    const denied = await page.goto(`/organiser/tournaments/${bravo.id}`);
    expect(denied?.status()).toBe(404);
    await expect(page.getByText("Bravo Hidden Cup")).toHaveCount(0);

    // The admin gate refuses in place (the same denial a player sees) and offers no admin controls.
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve organiser" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Organisers" })).toHaveCount(0);
    await context.close();
  });

  test("a suspended organiser is denied the organiser area, and regains it when reinstated", async ({ browser, request }) => {
    const orgA = await seedUser(request, ORG_A_EMAIL, "organiser", "Org Alpha");
    await seedOwnedTournament(request, orgA.id, "Alpha Suspended Cup", "alpha-suspended-cup");

    const org = await signInIn(browser, ORG_A_EMAIL, /\/organiser$/);
    await expect(org.page.getByText("Alpha Suspended Cup")).toBeVisible();
    await org.context.close();

    const admin = await signInIn(browser, ADMIN_EMAIL, /\/admin/);
    await admin.page.goto("/admin/organisers");
    await admin.page.locator("tr").filter({ hasText: "Org Alpha" }).getByRole("button", { name: "Suspend" }).click();
    await expect(admin.page.getByText("Organiser suspended.")).toBeVisible();

    const suspended = await signInIn(browser, ORG_A_EMAIL, /\/organiser$/);
    await expect(suspended.page.getByRole("heading", { name: "Access denied" })).toBeVisible();
    await expect(suspended.page.getByText("Alpha Suspended Cup")).toHaveCount(0);
    await suspended.context.close();

    await admin.page.goto("/admin/organisers");
    await admin.page.locator("tr").filter({ hasText: "Org Alpha" }).getByRole("button", { name: "Reinstate" }).click();
    await expect(admin.page.getByText("Organiser reinstated.")).toBeVisible();
    const back = await signInIn(browser, ORG_A_EMAIL, /\/organiser$/);
    await expect(back.page.getByText("Alpha Suspended Cup")).toBeVisible();
    await back.context.close();
    await admin.context.close();
  });

  test("a removed organiser is denied the organiser area and their account is a player account again", async ({ browser, request }) => {
    const orgA = await seedUser(request, ORG_A_EMAIL, "organiser", "Org Alpha");
    await seedOwnedTournament(request, orgA.id, "Alpha Removed Cup", "alpha-removed-cup");

    const admin = await signInIn(browser, ADMIN_EMAIL, /\/admin/);
    await admin.page.goto("/admin/organisers");
    await admin.page.locator("tr").filter({ hasText: "Org Alpha" }).getByRole("button", { name: "Remove access" }).click();
    await expect(admin.page.getByText(/Organiser access removed\./)).toBeVisible();

    const removed = await signInIn(browser, ORG_A_EMAIL, /\/dashboard/);
    await removed.page.goto("/organiser");
    await expect(removed.page.getByRole("heading", { name: "Access denied" })).toBeVisible();
    await expect(removed.page.getByText("Alpha Removed Cup")).toHaveCount(0);
    await removed.context.close();
    await admin.context.close();
  });
});

test.describe("Player boundaries (MOCK)", () => {
  test("player login routes to /dashboard, and the organiser and admin areas are refused", async ({ browser, request }) => {
    await seedUser(request, PLAYER_EMAIL, "player", "Mock Player");
    const { page, context } = await signInIn(browser, PLAYER_EMAIL, /\/dashboard/);

    await page.goto("/organiser");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "My tournaments" })).toHaveCount(0);

    await page.goto("/admin/organisers");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve organiser" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Organisers", level: 1 })).toHaveCount(0);
    await context.close();
  });

  test("a player's navigation has no admin or organiser links", async ({ browser, request }) => {
    await seedUser(request, PLAYER_EMAIL, "player", "Mock Player");
    const { page, context } = await signInIn(browser, PLAYER_EMAIL, /\/dashboard/);
    await expect(page.getByRole("link", { name: /^Admin/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Organiser/ })).toHaveCount(0);
    await context.close();
  });
});
