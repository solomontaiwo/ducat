import { defineConfig, devices } from "@playwright/test";

const skipBuild = process.env.PLAYWRIGHT_SKIP_BUILD === "1";
const desktopOnly = /@desktop-only\b/;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  workers: process.env.CI ? 3 : undefined,
  // One retry absorbs a rare hiccup; more would hide flaky tests and make a
  // failing run much longer.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:4173/",
    trace: "on-first-retry",
    // `reducedMotion` is a context option, not a test fixture: set at the top
    // level of `use` it was silently ignored and every test ran with motion.
    contextOptions: { reducedMotion: "reduce" },
    // The suite asserts the Italian copy and formatting: pin the browser locale
    // instead of depending on the runner's system language.
    locale: "it-IT",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", grepInvert: desktopOnly, use: { ...devices["Pixel 7"] } },
    // iPad mini portrait: 744 CSS px, just under the 767px breakpoint, so the
    // tablet layout is exercised on a touch device with the mobile navigation.
    {
      name: "ipad-mini",
      grepInvert: desktopOnly,
      use: {
        viewport: { width: 744, height: 1133 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: skipBuild
      ? "npm run preview -- --host 127.0.0.1"
      : "npm run build && npm run preview -- --host 127.0.0.1",
    url: "http://127.0.0.1:4173/",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
