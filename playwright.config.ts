import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a production build wired to the TEST-ONLY mock Supabase server
 * (tests/e2e/mock-supabase.mjs). Build first with `npm run build:e2e`.
 * PLAYWRIGHT_CHROMIUM_PATH may point at a local Chromium when Playwright's browser download is unavailable.
 */
const APP_PORT = 3100;
const MOCK_PORT = 54321;
const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_PATH;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /.*\.spec\.ts/,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    trace: "off",
    screenshot: "only-on-failure",
    launchOptions: {
      executablePath: chromiumPath,
      args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
  projects: [
    { name: "mobile-390", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 } },
    { name: "tablet-820", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop-1440", use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: [
    {
      command: "node tests/e2e/mock-supabase.mjs",
      url: `http://127.0.0.1:${MOCK_PORT}/__mailbox?email=x`,
      reuseExistingServer: false,
      env: { MOCK_SUPABASE_PORT: String(MOCK_PORT) },
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: `npx next start -H 0.0.0.0 -p ${APP_PORT}`,
      url: `http://localhost:${APP_PORT}/login`,
      reuseExistingServer: false,
      timeout: 120_000,
      // Runtime value (not only the build): the production origin policy requires an HTTPS SITE_URL.
      // The mock Supabase server does not validate redirect URLs, so this only satisfies the policy under test.
      env: { SITE_URL: "https://tech-gaming-three.vercel.app" },
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
