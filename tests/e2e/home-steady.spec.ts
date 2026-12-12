import { expect, test } from "@playwright/test";

// On a phone the homepage's looping pieces (rotating answers, typed text, redacted lines) run while
// the visitor scrolls past them. None of them may change a section's height: if one does, the
// whole page below it jumps under the visitor's finger.
test("homepage sections keep their height while their animations loop on a phone", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.waitForLoadState("networkidle");

  const heights = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("main section")].map((s) => `${s.id || s.getAttribute("aria-labelledby") || "?"}:${Math.round(s.getBoundingClientRect().height)}`),
    );

  // Bring every section into view once so each animation has started, then come back to the top.
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < total; y += 400) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(1500);
  const before = await heights();

  // Watch long enough for every loop to run through at least one full turn.
  const seen = new Set(before);
  for (let i = 0; i < 12; i += 1) {
    await page.waitForTimeout(1000);
    for (const h of await heights()) seen.add(h);
  }
  expect([...seen].filter((h) => !before.includes(h))).toEqual([]);
});
