import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";

/**
 * MOCK ONLY. Renders the important pages signed out and signed in, at each project's viewport
 * (desktop 1440, tablet 820, mobile 390). Each page must show a heading, no error or "something went wrong"
 * text, and no sideways page scroll. Screenshots are written to test-results/visual-review (not committed).
 * This proves layout and wiring on the mock. It is not a real-account check.
 */

const MOCK = "http://127.0.0.1:54321";
const PASSWORD = "Strong123";
const PLAYER_EMAIL = "visual.player@example.com";
const ORG_EMAIL = "visual.org@example.com";
const ADMIN_EMAIL = "visual.admin@example.com";

async function resetMock(request: APIRequestContext) {
  await request.post(`${MOCK}/__reset`);
  await request.post(`${MOCK}/__set-legal`, { data: { published: true } });
  await request.post(`${MOCK}/__seed-tournaments`);
}

async function seed(request: APIRequestContext, email: string, role: "admin" | "organiser" | "player", name: string) {
  const res = await request.post(`${MOCK}/__seed-eligible`, {
    data: { email, password: PASSWORD, player_name: name, free_fire_ign: name, role },
  });
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as { id: string };
}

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

async function inspect(page: Page, name: string) {
  const dir = test.info().outputPath("").replace(/\/?$/, "");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.getByText(/something went wrong/i)).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${name} must not scroll sideways`).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

test.describe("visual review (MOCK)", () => {
  test.beforeEach(async ({ request }) => {
    await resetMock(request);
  });

  test("signed-out public pages render cleanly", async ({ page }) => {
    for (const [name, path] of [
      ["home", "/"],
      ["login", "/login"],
      ["signup", "/signup"],
      ["forgot-password", "/forgot-password"],
      ["guardian-confirm", "/guardian/confirm"],
      ["tournaments", "/tournaments"],
      ["terms", "/terms"],
      ["privacy", "/privacy"],
    ] as const) {
      await page.goto(path);
      await inspect(page, `public-${name}`);
    }
  });

  test("a player sees the dashboard and profile; no organiser or admin links", async ({ browser, request }) => {
    await seed(request, PLAYER_EMAIL, "player", "Visual Player");
    const { page, context } = await signInIn(browser, PLAYER_EMAIL, /\/dashboard$/);
    await inspect(page, "player-dashboard");
    await page.goto("/dashboard/profile");
    await inspect(page, "player-profile");
    await expect(page.getByRole("link", { name: /organiser/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^admin$/i })).toHaveCount(0);
    await context.close();
  });

  test("an organiser sees the organiser dashboard", async ({ browser, request }) => {
    await seed(request, ORG_EMAIL, "organiser", "Visual Organiser");
    const { page, context } = await signInIn(browser, ORG_EMAIL, /\/organiser/);
    await inspect(page, "organiser-dashboard");
    await context.close();
  });

  test("an admin sees the admin overview", async ({ browser, request }) => {
    await seed(request, ADMIN_EMAIL, "admin", "Visual Admin");
    const { page, context } = await signInIn(browser, ADMIN_EMAIL, /\/admin/);
    await inspect(page, "admin-overview");
    await context.close();
  });
});
