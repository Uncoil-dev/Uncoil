import { expect, test, type Page } from "@playwright/test";

// On a phone, looping pieces (rotating answers, typed text, redacted lines, swapping captions) run
// while the visitor scrolls past them. None of them may change a section's height: if one does,
// the whole page below it jumps under the visitor's finger.
async function sectionHeightsSeen(page: Page) {
  const heights = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("main section")].map((s, i) => `${s.id || s.getAttribute("aria-labelledby") || i}:${Math.round(s.getBoundingClientRect().height)}`),
    );

  // Bring every section into view once so each animation has started.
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
  return [...seen].filter((h) => !before.includes(h));
}

for (const path of ["/"]) {
  test(`${path} keeps its section heights while its animations loop on a phone`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(await sectionHeightsSeen(page)).toEqual([]);
  });
}

// Links inside a sentence are exempt; every other footer link needs a 24px tall tap area.
test("footer links are big enough to tap on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pricing");
  const small = await page.locator("footer a:not(span a)").evaluateAll((links) =>
    links.filter((a) => a.getBoundingClientRect().height < 24).map((a) => `${a.textContent?.trim()} ${Math.round(a.getBoundingClientRect().height)}px`),
  );
  expect(small).toEqual([]);
});

// The dashboard's side menu is hidden on phones from the first paint, so the page never starts
// pushed right by the menu's width and then slides over once scripts run.
test("dashboard pages do not slide sideways while loading on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    (window as unknown as { shifts: number }).shifts = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number }[]) (window as unknown as { shifts: number }).shifts += e.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/demo/project/costs");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as { shifts: number }).shifts)).toBeLessThan(0.1);
});
