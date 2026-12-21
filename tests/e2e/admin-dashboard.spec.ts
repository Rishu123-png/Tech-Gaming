import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * MOCK ONLY. Milestone 5 admin dashboard in the browser, against a production build wired to the TEST-ONLY
 * mock Supabase server (tests/e2e/mock-supabase.mjs + mock-admin.mjs + mock-registration.mjs).
 *
 * These results check the app's wiring: the access gate, server actions, validation messages, filters,
 * pagination, the CSV route and the audit page. They are NOT real-database results. The rules themselves
 * (is_admin(), RLS, grants, the audit trigger, the RPC contracts) are proven only by the real-PostgreSQL suite,
 * tests/db/milestone-5-admin.test.ts.
 */

const MOCK = "http://127.0.0.1:54321";
const PASSWORD = "Strong123";
const SCREENSHOTS = join(process.cwd(), "docs", "screenshots", "m5-admin");
const SQUAD_OPEN = "00000000-0000-4000-8000-00000000a002";
const ADMIN_EMAIL = "mock.admin@example.com";
const PLAYER_EMAIL = "mock.player@example.com";

async function resetMock(request: APIRequestContext) {
  await request.post(`${MOCK}/__reset`);
  await request.post(`${MOCK}/__set-legal`, { data: { published: true } });
  await request.post(`${MOCK}/__seed-tournaments`);
}

async function seedUser(request: APIRequestContext, email: string, role: "admin" | "player", name: string) {
  const res = await request.post(`${MOCK}/__seed-eligible`, {
    data: { email, password: PASSWORD, player_name: name, free_fire_ign: name, role },
  });
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as { id: string; public_id: string; email: string };
}

async function signIn(page: Page, email: string, landing: RegExp = /\/dashboard/) {
  await page.goto("/login");
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(landing);
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

async function shot(page: Page, testName: string, label: string) {
  mkdirSync(SCREENSHOTS, { recursive: true });
  const project = test.info().project.name;
  await page.screenshot({ path: join(SCREENSHOTS, `${testName}-${label}-${project}.png`), fullPage: true });
}

test.beforeEach(async ({ request }) => {
  await resetMock(request);
  await seedUser(request, ADMIN_EMAIL, "admin", "Mock Admin");
  await seedUser(request, PLAYER_EMAIL, "player", "Mock Player");
});

test.describe("access control (MOCK)", () => {
  test("a signed-out visitor is sent to log in before any admin page renders", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login\?next=(\/|%2F)admin/);
  });

  test("a signed-in player sees Access denied on every admin page, and the export is refused", async ({ page }) => {
    await signIn(page, PLAYER_EMAIL);
    for (const path of ["/admin", "/admin/tournaments", "/admin/tournaments/new", "/admin/registrations", "/admin/audit"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
    }
    const exported = await page.context().request.get("/admin/registrations/export");
    expect(exported.status()).toBe(403);
    expect(await exported.text()).toContain("Administrator access is required");
  });
});

test.describe("admin dashboard (MOCK)", () => {
  test("overview renders the RPC counts and empty states, with no errors", async ({ page }) => {
    const errors = watchErrors(page);
    await signIn(page, ADMIN_EMAIL, /\/dashboard/);
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(page.locator("#stats-tournaments")).toBeVisible();
    await expect(page.getByText("No registrations yet. Status counts appear once players register.")).toBeVisible();
    await expect(page.getByText("MOCK Solo Cup")).toBeVisible();
    await shot(page, "admin", "overview");
    expect(errors).toEqual([]);
  });

  test("tournament list: all statuses are shown, search and format filter narrow the list", async ({ page }) => {
    await signIn(page, ADMIN_EMAIL, /\/dashboard/);
    await page.goto("/admin/tournaments");
    for (const title of ["MOCK Solo Cup", "MOCK Squad Clash", "MOCK Closed Cup"]) {
      await expect(page.getByText(title).first()).toBeVisible();
    }
    await page.goto("/admin/tournaments?q=squad");
    await expect(page.getByText("MOCK Squad Clash").first()).toBeVisible();
    await expect(page.getByText("MOCK Solo Cup")).toHaveCount(0);
    await page.goto("/admin/tournaments?format=solo");
    await expect(page.getByText("MOCK Squad Clash")).toHaveCount(0);
    await expect(page.getByText("MOCK Solo Cup").first()).toBeVisible();
    await shot(page, "tournaments", "list");
  });

  test("creating a tournament: empty submit shows field errors, a taken slug and bad dates are refused, a valid one saves and is audited", async ({ page }) => {
    await signIn(page, ADMIN_EMAIL, /\/dashboard/);
    await page.goto("/admin/tournaments/new");
    await page.getByRole("button", { name: "Create tournament" }).click();
    await expect(page.locator("[aria-invalid='true']").first()).toBeVisible();
    await shot(page, "tournaments", "create-empty-errors");

    const fill = async (slug: string, starts: string, ends: string) => {
      await page.locator("input[name=title]").fill("MOCK Admin Cup");
      await page.locator("input[name=slug]").fill(slug);
      await page.locator("select[name=format]").selectOption("solo");
      await page.locator("select[name=status]").selectOption("upcoming");
      await page.locator("input[name=registration_deadline]").fill("2027-01-05T18:00");
      await page.locator("input[name=starts_at]").fill(starts);
      await page.locator("input[name=ends_at]").fill(ends);
    };

    await fill("mock-solo-open", "2027-01-10T10:00", "2027-01-12T10:00");
    await page.getByRole("button", { name: "Create tournament" }).click();
    await expect(page.getByText("Another tournament already uses this slug.").first()).toBeVisible();

    await fill("mock-admin-cup", "2027-01-10T10:00", "2027-01-09T10:00");
    await page.getByRole("button", { name: "Create tournament" }).click();
    await expect(page.getByText("The end must be after the start.").first()).toBeVisible();

    await fill("mock-admin-cup", "2027-01-10T10:00", "2027-01-12T10:00");
    await page.getByRole("button", { name: "Create tournament" }).click();
    await expect(page).toHaveURL(/\/admin\/tournaments\/[0-9a-f-]{36}\?created=1/);

    await page.goto("/admin/audit");
    await expect(page.getByText("tournament.created").first()).toBeVisible();
    await page.goto("/admin/audit?action=tournament");
    await expect(page.getByText("tournament.created").first()).toBeVisible();
    await page.goto("/admin/audit?action=registrations.exported");
    await expect(page.getByText("No entries match these filters.")).toBeVisible();
    await shot(page, "audit", "filtered-empty");
  });
});

test.describe("registrations and export (MOCK)", () => {
  test("a squad registration is listed, its detail loads, and the CSV holds only the allowed columns and is audited", async ({ page, request }) => {
    const members: string[] = [];
    for (const [i, name] of ["Lead", "Two", "Three", "Four"].entries()) {
      const m = await seedUser(request, `squad.${i}@example.com`, "player", `${name}Mock`);
      members.push(m.id);
    }
    const seeded = await request.post(`${MOCK}/__seed-squad`, {
      data: { tournament_id: SQUAD_OPEN, leader_id: members[0], member_ids: members, name: "MOCK Team Alpha" },
    });
    expect(seeded.ok()).toBeTruthy();
    const { registration_id } = (await seeded.json()) as { registration_id: string };

    await signIn(page, ADMIN_EMAIL, /\/dashboard/);
    await page.goto("/admin/registrations");
    await expect(page.getByText("MOCK Team Alpha").first()).toBeVisible();
    await page.goto("/admin/registrations?format=squad");
    await expect(page.getByText("MOCK Team Alpha").first()).toBeVisible();
    await shot(page, "registrations", "list");
    await page.goto("/admin/registrations?format=solo");
    await expect(page.getByText("MOCK Team Alpha")).toHaveCount(0);

    await page.goto(`/admin/registrations/${registration_id}`);
    await expect(page.getByText("MOCK Squad Clash").first()).toBeVisible();
    await shot(page, "registrations", "detail");

    const res = await page.context().request.get("/admin/registrations/export?format=squad");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(res.headers()["content-disposition"]).toContain("attachment; filename=");
    const csv = await res.text();
    const header = csv.replace(/^\uFEFF/, "").split("\r\n")[0];
    expect(header).toBe(
      "Registration ID,Tournament,Tournament slug,Tournament status,Format,Registration status,Registered (UTC),Public player ID,Player name,Free Fire IGN,Free Fire UID,Team name",
    );
    expect(csv).toContain("MOCK Team Alpha");
    expect(csv.toLowerCase()).not.toContain("@example.com");
    expect(csv.toLowerCase()).not.toContain("date_of_birth");

    await page.goto("/admin/audit?action=registrations.exported");
    await expect(page.getByText("registrations.exported").first()).toBeVisible();
    await shot(page, "audit", "export-recorded");
  });

  test("the audit log is read-only: there are no edit or delete controls", async ({ page }) => {
    await signIn(page, ADMIN_EMAIL, /\/dashboard/);
    await page.goto("/admin/audit");
    await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
    await expect(page.getByRole("button", { name: /delete|edit|remove/i })).toHaveCount(0);
  });
});
