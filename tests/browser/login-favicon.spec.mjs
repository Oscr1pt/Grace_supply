import { expect, test } from "@playwright/test";

test("Grace Supply SVG favicon is linked and served by the app", async ({ page }) => {
  await page.goto("/login");

  const href = await page.locator('link[rel="icon"]').getAttribute("href");
  expect(href).toBe("/favicon.svg");

  const response = await page.request.get(new URL(href, page.url()).toString());
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toContain("image/svg+xml");
  expect(await response.text()).toContain("GRACE SUPPLY");
});
