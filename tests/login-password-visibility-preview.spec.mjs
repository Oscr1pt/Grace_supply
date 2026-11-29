import { expect, test } from "@playwright/test";

test("password visibility supports pointer and keyboard without clearing the value", async ({
  page,
}) => {
  await page.goto("/tests/fixtures/password-toggle-preview.html");

  const password = page.locator("#password");
  const showToggle = page.getByRole("button", { name: "Mostrar contraseña" });

  await expect(password).toHaveAttribute("type", "password");
  await password.fill("synthetic-password-value");
  await showToggle.click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("synthetic-password-value");
  await expect(page.getByRole("button", { name: "Ocultar contraseña" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.getByRole("button", { name: "Ocultar contraseña" }).press("Space");
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveValue("synthetic-password-value");

  await page.getByRole("button", { name: "Mostrar contraseña" }).press("Enter");
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("synthetic-password-value");
});
