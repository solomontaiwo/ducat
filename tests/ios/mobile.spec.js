import { expect, test } from "@playwright/test";

async function capture(page, info, name) {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await info.attach(name, { body: await page.screenshot({ animations: "disabled", scale: "css" }), contentType: "image/png" });
}

for (const colorScheme of ["light", "dark"]) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });
    test("onboarding and local dashboard", async ({ page }, info) => {
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      const button = name => page.getByRole("button", { name, exact: true }).first();
      await page.goto("/welcome");
      await expect(button("Iniziamo")).toBeVisible();
      await capture(page, info, "welcome");
      await button("Iniziamo").click();
      await page.getByRole("button", { name: /^Tieni premuto per cifrare/ }).press("Enter");
      await button("Continua").click();
      await button("Continua senza account").click();
      await expect(page).toHaveURL(/\/dashboard$/);
      const summary = page.getByRole("region", { name: /riepilogo/i });
      await expect(summary).toBeVisible();
      await capture(page, info, "dashboard");
      if (info.project.name === "iphone-duo") {
        for (const [width, height] of [[951, 669], [669, 951], [466, 678]]) {
          await page.setViewportSize({ width, height });
          await expect(summary).toBeVisible();
          await capture(page, info, `dashboard-${width}x${height}`);
        }
      }
      await page.reload();
      await expect(summary).toBeVisible();
      expect(errors).toEqual([]);
    });
  });
}
