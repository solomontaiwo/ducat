import { defineConfig, devices } from "@playwright/test";

const profiles = [
  ["iphone-16e", 390, 844, "iPhone 16e"],
  ["iphone-16", 393, 852, "iPhone 16"],
  ["iphone-16-pro-max", 440, 956, "iPhone 16 Pro Max"],
  ["ipad-11", 820, 1180],
  ["ipad-11-landscape", 1180, 820],
  ["ipad-pro-13", 1032, 1376],
  ["ipad-pro-13-landscape", 1376, 1032],
  ["iphone-duo", 466, 678, "iPhone 16"],
];

export default defineConfig({
  testDir: "./tests/ios",
  outputDir: "test-results/ios",
  workers: 2,
  reporter: [["list"], ["html", { outputFolder: "playwright-report/ios", open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:4174/",
    locale: "it-IT",
    contextOptions: { reducedMotion: "reduce" },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: profiles.map(([name, width, height, model]) => ({
    name,
    use: {
      ...devices[model ?? "iPad Pro 11"],
      browserName: "webkit",
      viewport: { width, height },
      screen: { width, height },
    },
  })),
  webServer: {
    command: "npm run mobile:build -- --outDir build/ios-webkit && npm run preview -- --outDir build/ios-webkit --host 127.0.0.1 --port 4174 --strictPort",
    env: { VITE_SUPABASE_URL: "https://demo-ducat.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo" },
    url: "http://127.0.0.1:4174/",
    timeout: 120_000,
  },
});
