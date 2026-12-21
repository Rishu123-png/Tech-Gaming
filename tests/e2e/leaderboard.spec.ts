import { test, expect, type APIRequestContext } from "@playwright/test";

/**
 * MOCK E2E for the public leaderboard. The standings RPC is the TEST-ONLY mock in tests/e2e/mock-*.mjs.
 * These tests prove the page's states and rendering only. Ranking rules are proven in tests/db
 * (round-21-standings.test.ts, real PostgreSQL). Do not report these as database results.
 */

const MOCK = "http://127.0.0.1:54321";
const SOLO = "00000000-0000-4000-8000-00000000a001";

async function reset(request: APIRequestContext) {
  await request.post(`${MOCK}/__reset`);
  await request.post(`${MOCK}/__seed-tournaments`);
}

test.describe("MOCK: public leaderboard states", () => {
  test.beforeEach(async ({ request }) => {
    await reset(request);
  });

  test("empty: no standings yet, and no sample player names", async ({ page }) => {
    await page.goto(`/leaderboard?tournament=${SOLO}`);
    await expect(page.getByRole("heading", { name: "No standings yet" })).toBeVisible();
    await expect(page.getByText("NOVA_SHADE")).toHaveCount(0);
    await expect(page.getByText(/demo/i)).toHaveCount(0);
  });

  test("populated: rows come from the standings RPC with wins and kills", async ({ page, request }) => {
    await request.post(`${MOCK}/__set-standings`, {
      data: {
        tournament_id: SOLO,
        format: "solo",
        rows: [
          { rank: 1, name: "IGN_ALPHA", matches: 3, wins: 2, kills: 14, points: 61 },
          { rank: 2, name: "IGN_BRAVO", matches: 3, wins: 1, kills: 9, points: 44 },
          { rank: 2, name: "IGN_CHARLIE", matches: 3, wins: 1, kills: 9, points: 44 },
        ],
      },
    });
    await page.goto(`/leaderboard?tournament=${SOLO}`);
    if (test.info().project.name.startsWith("mobile")) {
      // Below md the standings are stacked cards (an ordered list), not a table.
      await expect(page.getByRole("listitem").filter({ hasText: "IGN_" })).toHaveCount(3);
      await expect(page.getByText("2 wins · 14 kills")).toBeVisible();
      // Singular counts read correctly: one win, not "1 wins".
      await expect(page.getByText("1 win · 9 kills").first()).toBeVisible();
      await expect(page.getByText(/\b1 wins\b/)).toHaveCount(0);
      return;
    }
    const table = page.getByRole("table", { name: "Solo standings" });
    await expect(table).toBeVisible();
    await expect(table.getByRole("row")).toHaveCount(4); // header + 3 rows
    await expect(table.getByRole("rowheader", { name: "IGN_ALPHA" })).toBeVisible();
    // Equal ranks are shown as returned (competition ranking).
    const rankCells = table.locator("tbody tr td:first-child");
    await expect(rankCells.nth(1)).toHaveText("02");
    await expect(rankCells.nth(2)).toHaveText("02");
  });

  test("error: a failed standings call shows an explicit alert, not sample rows", async ({ page, request }) => {
    await request.post(`${MOCK}/__fail-next-rpc`, { data: { name: "get_public_standings" } });
    await page.goto(`/leaderboard?tournament=${SOLO}`);
    // Next.js adds its own empty role=alert announcer, so scope to the message text.
    await expect(page.getByRole("alert").filter({ hasText: "Standings could not be loaded" })).toBeVisible();
    await expect(page.getByText("NOVA_SHADE")).toHaveCount(0);
  });

  test("tournament switcher marks the current tournament with aria-current", async ({ page }) => {
    await page.goto(`/leaderboard?tournament=${SOLO}`);
    const nav = page.getByRole("navigation", { name: "Tournament" });
    await expect(nav.getByRole("link", { name: "MOCK Solo Cup" })).toHaveAttribute("aria-current", "page");
  });
});
