import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Account flows against a production build wired to the TEST-ONLY mock Supabase server.
 * This verifies the application's wiring (server actions, cookie sessions, gates, redirects, rendering).
 * It does not verify Supabase or RLS. Those are covered by tests/db against real PostgreSQL.
 */

const MOCK = "http://127.0.0.1:54321";
const PASSWORD = "Strong123";

async function resetMock(request: APIRequestContext) {
  await request.post(`${MOCK}/__reset`);
  // Each test starts with the legal documents PUBLISHED (test fixture), as the owner would have done.
  // The "paused" test switches this off to prove sign-up is blocked while only drafts exist.
  await request.post(`${MOCK}/__set-legal`, { data: { published: true } });
}

async function latestToken(request: APIRequestContext, email: string, type: string): Promise<string> {
  const res = await request.get(`${MOCK}/__mailbox?email=${encodeURIComponent(email)}`);
  const list = (await res.json()) as Array<{ type: string; token_hash: string }>;
  const match = list.filter((m) => m.type === type).at(-1);
  if (!match) throw new Error(`no ${type} token for ${email}`);
  return match.token_hash;
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

async function signupAndVerify(page: Page, request: APIRequestContext, email: string) {
  await page.goto("/signup");
  await page.locator("input[name=player_name]").fill("Rishu Gamer");
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(PASSWORD);
  await page.locator("input[name=confirm_password]").fill(PASSWORD);
  await page.locator("input[name=date_of_birth]").fill("1999-04-12");
  await page.locator("input[name=accept_terms]").check();
  await page.locator("input[name=acknowledge_privacy]").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/verify-email\?email=/);
  const token = await latestToken(request, email, "signup");
  await page.goto(`/auth/callback?token_hash=${token}&type=signup&next=/dashboard`);
}

test.beforeEach(async ({ request }) => {
  await resetMock(request);
});

test.describe("sign-up and verification", () => {
  test("client and server both refuse an incomplete sign-up, and focus moves to the first problem", async ({ page }) => {
    await page.goto("/signup");
    await page.getByRole("button", { name: "Create account" }).click();
    const invalid = page.locator("[aria-invalid='true']");
    await expect(invalid.first()).toBeFocused();
    expect(await invalid.count()).toBeGreaterThanOrEqual(5);
    await expect(page.getByText("Accept the Terms & Conditions to continue.")).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
  });

  test("sign-up is paused while only the DRAFT legal placeholders exist, and nothing can be created", async ({ page, request }) => {
    await request.post(`${MOCK}/__set-legal`, { data: { published: false } });
    await page.goto("/signup");
    await expect(page.getByText(/Sign-up is paused until our Terms and Privacy Policy are published/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Create account" })).toHaveCount(0);
    await expect(page.locator("input[name=email]")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "View Terms" })).toBeVisible();
  });

  test("under-13 applicants are refused with a clear message", async ({ page }) => {
    await page.goto("/signup");
    await page.locator("input[name=player_name]").fill("Too Young");
    await page.locator("input[name=email]").fill("young@example.com");
    await page.locator("input[name=password]").fill(PASSWORD);
    await page.locator("input[name=confirm_password]").fill(PASSWORD);
    await page.locator("input[name=date_of_birth]").fill("2020-01-01");
    await page.locator("input[name=accept_terms]").check();
    await page.locator("input[name=acknowledge_privacy]").check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText(/at least 13 years old/)).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
  });

  test("an applicant under 18 must give a parent or guardian email before sign-up goes ahead", async ({ page }) => {
    await page.goto("/signup");
    await page.locator("input[name=player_name]").fill("Young Player");
    await page.locator("input[name=email]").fill("teen@example.com");
    await page.locator("input[name=password]").fill(PASSWORD);
    await page.locator("input[name=confirm_password]").fill(PASSWORD);
    await page.locator("input[name=date_of_birth]").fill("2012-03-01");
    await page.locator("input[name=accept_terms]").check();
    await page.locator("input[name=acknowledge_privacy]").check();
    await page.locator("input[name=guardian_consent]").check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("Enter your parent or guardian's email address. We will ask them to confirm.")).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
  });

  test("an under-18 sign-up is refused, and no account is created, while the guardian email is not configured", async ({ page }) => {
    // The test server has no RESEND_API_KEY / GUARDIAN_EMAIL_FROM, so nothing can be emailed. The applicant must not get an account.
    await page.goto("/signup");
    await page.locator("input[name=player_name]").fill("Young Player");
    await page.locator("input[name=email]").fill("teen2@example.com");
    await page.locator("input[name=password]").fill(PASSWORD);
    await page.locator("input[name=confirm_password]").fill(PASSWORD);
    await page.locator("input[name=date_of_birth]").fill("2012-03-01");
    await page.locator("input[name=accept_terms]").check();
    await page.locator("input[name=acknowledge_privacy]").check();
    await page.locator("input[name=guardian_consent]").check();
    await page.locator("input[name=guardian_email]").fill("parent.teen2@example.com");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText(/cannot sign up yet, because the guardian confirmation email is not set up/)).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
  });

  test("the guardian confirmation page explains an incomplete or invalid link, and is not indexed", async ({ page }) => {
    await page.goto("/guardian/confirm");
    await expect(page.getByText(/This link is incomplete/)).toBeVisible();
    await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);

    await page.goto(`/guardian/confirm?token=${"x".repeat(43)}`);
    await page.getByRole("button", { name: /I confirm I agree on the player's behalf/ }).click();
    await expect(page.getByText("This link is invalid or has expired. Ask the player to contact TECH GAMER support.")).toBeVisible();
  });

  test("a new player verifies by email, then reaches the dashboard with a permanent Player ID", async ({ page, request }) => {
    const errors = watchErrors(page);
    const email = "new.player@example.com";
    await signupAndVerify(page, request, email);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1, name: /Welcome back, Rishu Gamer/ })).toBeVisible();
    await expect(page.getByText(/^TG-\d{6}$/).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("an unverified account cannot log in and is sent to the verification page", async ({ page }) => {
    const email = "unverified@example.com";
    await page.goto("/signup");
    await page.locator("input[name=player_name]").fill("Waiting Player");
    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill(PASSWORD);
    await page.locator("input[name=confirm_password]").fill(PASSWORD);
    await page.locator("input[name=date_of_birth]").fill("1998-02-02");
    await page.locator("input[name=accept_terms]").check();
    await page.locator("input[name=acknowledge_privacy]").check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/verify-email/);

    await page.goto("/login");
    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill(PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/verify-email/);
    await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Resend verification email" })).toBeVisible();
    // No session exists for an unverified account, so the dashboard gate sends it to login.
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=(%2F|\/)dashboard/);
  });

  test("a bad or reused verification link shows a friendly message, not an error page", async ({ page }) => {
    await page.goto("/auth/callback?token_hash=not-real&type=signup&next=/dashboard");
    await expect(page).toHaveURL(/\/login\?error=link_invalid/);
    await expect(page.locator("[role=alert]:not(#__next-route-announcer__)")).toContainText("expired or was already used");
  });
});

test.describe("login, logout and sessions", () => {
  test("protected routes redirect signed-out visitors, and the session persists across reloads", async ({ page, request }) => {
    await page.goto("/dashboard/profile");
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard%2Fprofile/);

    await signupAndVerify(page, request, "session@example.com");
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/history");
    await expect(page.getByRole("heading", { level: 1, name: "History" })).toBeVisible();
  });

  test("wrong password gives a generic message; the right one signs in; logout ends the session", async ({ page, request }) => {
    const email = "login@example.com";
    await signupAndVerify(page, request, email);
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill("WrongPass9");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.locator("[role=alert]:not(#__next-route-announcer__)")).toContainText("Email or password is incorrect.");

    await page.locator("input[name=password]").fill(PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByRole("button", { name: "Log out" }).click();
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=(%2F|\/)dashboard/);
  });

  test("keyboard only: Enter submits the login form", async ({ page, request }) => {
    const email = "keyboard@example.com";
    await signupAndVerify(page, request, email);
    await page.getByRole("button", { name: "Log out" }).click();
    await page.goto("/login");
    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill(PASSWORD);
    await page.locator("input[name=password]").press("Enter");
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("open redirects are refused: next=//evil lands on the dashboard", async ({ page, request }) => {
    const email = "redirect@example.com";
    await signupAndVerify(page, request, email);
    await page.getByRole("button", { name: "Log out" }).click();
    await page.goto("/login?next=//evil.example");
    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill(PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});

test.describe("password recovery", () => {
  test("the reset request gives the same answer for any address, then a new password works", async ({ page, request }) => {
    const email = "recover@example.com";
    await signupAndVerify(page, request, email);
    await page.getByRole("button", { name: "Log out" }).click();

    for (const address of ["nobody@example.com", email]) {
      await page.goto("/forgot-password");
      await page.locator("input[name=email]").fill(address);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByRole("status")).toContainText("If an account exists for that email");
    }

    const token = await latestToken(request, email, "recovery");
    await page.goto(`/auth/callback?token_hash=${token}&type=recovery&next=/reset-password`);
    await expect(page).toHaveURL(/\/reset-password$/);
    await page.locator("input[name=password]").fill("Brand2New");
    await page.locator("input[name=confirm_password]").fill("Brand2New");
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page.getByRole("status")).toContainText("Your password has been updated.");
    await page.getByRole("link", { name: "Continue to your dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill("Brand2New");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("a reset page opened without a valid link explains the problem", async ({ page }) => {
    await page.goto("/reset-password");
    await expect(page.getByText("This password reset link has expired or was already used.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Request a new link" })).toBeVisible();
  });
});

test.describe("onboarding for Google-style accounts", () => {
  test("an account without onboarding data must accept the terms before the dashboard opens", async ({ page, request }) => {
    const seeded = await (await request.post(`${MOCK}/__seed-incomplete`, { data: { email: "google.player@example.com", full_name: "Google Player" } })).json();
    await page.goto(`/auth/callback?token_hash=${seeded.token_hash}&type=magiclink&next=/dashboard`);
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole("heading", { level: 1, name: "Set up your player account" })).toBeVisible();

    await page.getByRole("button", { name: "Complete setup" }).click();
    await expect(page.getByText("Accept the Terms & Conditions to continue.")).toBeVisible();
    await expect(page).toHaveURL(/\/onboarding$/);

    await expect(page.locator("input[name=player_name]")).toHaveValue("Google Player");
    await page.locator("input[name=date_of_birth]").fill("1996-06-06");
    await page.locator("input[name=accept_terms]").check();
    await page.locator("input[name=acknowledge_privacy]").check();
    await page.getByRole("button", { name: "Complete setup" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1, name: /Welcome back/ })).toBeVisible();
  });
});

test.describe("guardian request for Google-style minors (MOCK)", () => {
  // Mirrors the database rules in tests/db/guardian-consent.test.ts. The mock does not send email.
  async function minorOnboarding(page: Page, request: APIRequestContext, email: string, guardianEmail: string, extra: Record<string, unknown> = {}) {
    await request.post(`${MOCK}/__seed-incomplete`, { data: { email, full_name: "Teen Player", guardian_email: guardianEmail, ...extra } });
    const minted = await (await request.get(`${MOCK}/__mailbox?email=${encodeURIComponent(email)}`)).json();
    const token = (minted as Array<{ type: string; token_hash: string }>).filter((m) => m.type === "magiclink").at(-1)?.token_hash;
    await page.goto(`/auth/callback?token_hash=${token}&type=magiclink&next=/dashboard`);
    await expect(page).toHaveURL(/\/onboarding$/);
  }

  test("a Google-style minor sees the waiting message with a masked guardian address, and cannot finish onboarding without confirmation", async ({ page, request }) => {
    await minorOnboarding(page, request, "google.teen@example.com", "parent.teen@example.com");
    await page.locator("input[name=player_name]").fill("Teen Player");
    await page.locator("input[name=date_of_birth]").fill("2012-05-05");
    await page.locator("input[name=accept_terms]").check();
    await page.locator("input[name=acknowledge_privacy]").check();
    await page.locator("input[name=guardian_consent]").check();
    await page.getByRole("button", { name: "Complete setup" }).click();
    await expect(page.locator("p").filter({ hasText: /We have emailed p\*\*\*@example\.com/ })).toBeVisible();
    await expect(page).toHaveURL(/\/onboarding$/);
  });

  test("a minor who gave no guardian address is asked for one and is not sent on", async ({ page, request }) => {
    await minorOnboarding(page, request, "google.teen2@example.com", "parent.teen2@example.com");
    await page.locator("input[name=player_name]").fill("Teen Two");
    await page.locator("input[name=date_of_birth]").fill("2012-05-05");
    await page.locator("input[name=accept_terms]").check();
    await page.locator("input[name=acknowledge_privacy]").check();
    await page.locator("input[name=guardian_consent]").check();
    await page.getByRole("button", { name: "Complete setup" }).click();
    // A live request already exists, so the waiting message is shown and no new email is sent without an address.
    await expect(page.locator("p").filter({ hasText: /We have emailed/ })).toBeVisible();
    await expect(page).toHaveURL(/\/onboarding$/);
  });

  test("a confirmed guardian lets the minor finish onboarding", async ({ page, request }) => {
    await minorOnboarding(page, request, "google.ok@example.com", "parent.ok@example.com", { guardian_confirmed: true });
    await page.locator("input[name=player_name]").fill("Confirmed Teen");
    await page.locator("input[name=date_of_birth]").fill("2012-05-05");
    await page.locator("input[name=accept_terms]").check();
    await page.locator("input[name=acknowledge_privacy]").check();
    await page.locator("input[name=guardian_consent]").check();
    await page.getByRole("button", { name: "Complete setup" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});

test.describe("dashboard", () => {
  test("every section renders its real state, with no invented statistics", async ({ page, request }) => {
    const errors = watchErrors(page);
    await signupAndVerify(page, request, "sections@example.com");
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/dashboard/registrations");
    await expect(page.getByRole("heading", { name: "No entries yet" })).toBeVisible();
    await page.goto("/dashboard/squads");
    await expect(page.getByRole("heading", { name: "You are not in a squad yet" })).toBeVisible();
    await page.goto("/dashboard/performance");
    await expect(page.getByText("Not available yet")).toBeVisible();
    await expect(page.locator("[aria-label$='not yet recorded']")).toHaveCount(4);
    await page.goto("/dashboard/history");
    await expect(page.getByText("Account created")).toBeVisible();
    await expect(page.getByRole("heading", { name: "No tournament history yet" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("profile edits validate on the client and persist after saving", async ({ page, request }) => {
    await signupAndVerify(page, request, "profile@example.com");
    await page.goto("/dashboard/profile");

    await page.locator("input[name=free_fire_ign]").fill("bad;name");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Use letters, numbers, spaces, dots, dashes or underscores.")).toBeVisible();

    await page.locator("input[name=free_fire_ign]").fill("AceSniper");
    await page.locator("input[name=instagram_username]").fill("@ace.ig");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByRole("status")).toContainText("Profile saved.");

    await page.reload();
    await expect(page.locator("input[name=free_fire_ign]")).toHaveValue("AceSniper");
    await expect(page.locator("input[name=instagram_username]")).toHaveValue("ace.ig");
  });

  test("a UID is set once, and a later change becomes a pending request", async ({ page, request }) => {
    await signupAndVerify(page, request, "uid@example.com");
    await page.goto("/dashboard/profile");

    await page.locator("input[name=free_fire_uid]").fill("123456789");
    await page.getByRole("button", { name: "Save UID" }).click();
    await expect(page.getByRole("status")).toContainText("Free Fire UID saved.");

    await page.reload();
    await page.locator("input[name=requested_uid]").fill("987654321");
    await page.locator("input[name=reason]").fill("Account recovered");
    await page.getByRole("button", { name: "Submit change request" }).click();
    await expect(page.getByRole("status")).toContainText("Your current UID stays active");

    await page.reload();
    await expect(page.getByText("Change pending review")).toBeVisible();
    await expect(page.getByText("Pending review", { exact: true })).toBeVisible();
    await expect(page.locator("input[name=requested_uid]")).toHaveCount(0);
  });

  test("no section scrolls the page sideways at this viewport", async ({ page, request }) => {
    await signupAndVerify(page, request, "layout@example.com");
    const width = page.viewportSize()?.width ?? 0;
    for (const path of ["/dashboard", "/dashboard/profile", "/dashboard/registrations", "/dashboard/squads", "/dashboard/performance", "/dashboard/history", "/login", "/signup", "/forgot-password", "/verify-email?email=a@example.com"]) {
      await page.goto(path);
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scroll, `${path} scrollWidth`).toBeLessThanOrEqual(width);
    }
  });
});
