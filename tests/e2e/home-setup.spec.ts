import { expect, test, type Page } from "@playwright/test";
import { promptFor } from "../../src/components/marketing/home/prompt.ts";

const consent = JSON.stringify({ version: "2026-12-19", analytics: false, marketing: false });

async function openSetup(page: Page) {
  await page.addInitScript((stored) => window.localStorage.setItem("uncoil.consent", stored), consent);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const setup = page.locator("#pw-setup");
  await setup.scrollIntoViewIfNeeded();
  // A click before the page is interactive does nothing, so wait until a tab answers.
  const tab = setup.getByRole("tab", { name: "Codex" });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 500 });
  }).toPass({ timeout: 20_000 });
  return setup;
}

test("the setup box copies the full prompt for the picked coding agent", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const setup = await openSetup(page);
  for (const agent of ["Cursor", "Codex", "Claude Code"] as const) {
    await setup.getByRole("tab", { name: agent }).click();
    await setup.getByRole("tabpanel").getByRole("button", { name: /copies the full prompt/i }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(promptFor(agent));
  }
});

test("the page stays still behind the full prompt, and Escape goes back to its link", async ({ page }) => {
  const setup = await openSetup(page);
  const link = setup.getByRole("button", { name: "See the full prompt" });
  await link.click();
  const dialog = page.getByRole("dialog", { name: "The full setup prompt" });
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.move(5, 300);
  await page.mouse.wheel(0, 900);
  await dialog.getByRole("button", { name: "Close" }).focus();
  await page.keyboard.press("PageDown");
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(link).toBeFocused();
});
