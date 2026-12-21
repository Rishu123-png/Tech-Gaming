import { test, expect } from "@playwright/test";

/**
 * MOCK E2E (no database). Keyboard behaviour of the mobile menu on the 390px project.
 * The hamburger only exists below the lg breakpoint, so other projects skip this file.
 */
test.describe("MOCK: mobile menu keyboard behaviour", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-390", "hamburger menu is only shown on mobile");
  });

  test("keyboard opens the menu with focus inside, Tab wraps, Escape returns focus", async ({ page }) => {
    await page.goto("/");
    // The button is named "Open menu" when closed and "Close menu" when open, so locate it by its role on the header.
    const hamburger = page.locator("header").getByRole("button", { name: /menu$/ });
    await expect(hamburger).toHaveAccessibleName("Open menu");
    await hamburger.focus();
    await page.keyboard.press("Enter");

    await expect(hamburger).toHaveAttribute("aria-expanded", "true");
    const menu = page.locator("#mobile-menu");
    const firstLink = menu.getByRole("link").first();
    await expect(firstLink).toBeFocused();

    // Shift+Tab from the first menu link goes back to the hamburger, not to the page behind the overlay.
    await page.keyboard.press("Shift+Tab");
    await expect(hamburger).toBeFocused();

    // Tab from the hamburger returns to the first link.
    await page.keyboard.press("Tab");
    await expect(firstLink).toBeFocused();

    // Tab from the last menu link wraps to the hamburger.
    const lastLink = menu.getByRole("link").last();
    await lastLink.focus();
    await page.keyboard.press("Tab");
    await expect(hamburger).toBeFocused();

    // Escape closes the menu and returns focus to the control that opened it.
    await page.keyboard.press("Escape");
    await expect(hamburger).toHaveAttribute("aria-expanded", "false");
    await expect(hamburger).toBeFocused();
    await expect(menu).toHaveAttribute("inert", "");
  });
});
