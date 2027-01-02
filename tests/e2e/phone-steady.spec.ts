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

// Wide tables and code scroll inside the article. They must not widen it, because the page cuts off
// everything past the screen edge.
test("comparison articles fit the screen on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/compare/datadog");
  const right = await page.locator("#full-comparison article").evaluate((el) => Math.round(el.getBoundingClientRect().right));
  expect(right).toBeLessThanOrEqual(390);
});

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

// On a small phone a long trace must still open on its failed step with that step on screen: the
// header and toolbars may not squeeze the steps list down to a sliver.
test("a long trace opens with its failed step on screen on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const runId = "phone_long_run";
  const failed = `${runId}_s240`;
  const spans = Array.from({ length: 300 }, (_, i) => ({
    runId, spanId: i === 0 ? `${runId}_root` : `${runId}_s${i}`, parentSpanId: i === 0 ? "" : `${runId}_root`,
    spanType: i === 0 ? "agent" : i % 2 ? "tool" : "llm", toolName: i % 2 ? `tool_${i % 5}` : "", modelId: i % 2 ? "" : "gpt-4.1",
    inputTokens: i % 2 ? 0 : 900, createdAt: new Date(Date.UTC(2026, 11, 1, 10, 0, 0, i * 40)).toISOString(), latencyMs: 35, costUsd: 0,
    input: "{}", output: "ok", metadata: "{}", tags: [],
    errorType: `${runId}_s${i}` === failed ? "Timeout" : "", errorMessage: `${runId}_s${i}` === failed ? "tool timed out" : "",
  }));
  await page.route("**/api/projects/demo/runs/*/spans*", (route) =>
    route.request().url().includes(runId) ? route.fulfill({ json: { spans } }) : route.continue());
  await page.route("**/api/projects/demo/traces?*", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.rows?.length) body.rows = [{ ...body.rows[0], runId, traceName: "phone-long-run", spanCount: 300, errorCount: 1 }, ...body.rows];
    await route.fulfill({ response, json: body });
  });
  await page.goto("/demo/project/tracing");
  await page.locator('[aria-label*="phone-long-run"]').first().click();
  const row = page.locator(`#step-${failed} > div`).first();
  await expect(row).toBeVisible();
  await page.waitForTimeout(500);
  const [box, list] = await Promise.all([row.boundingBox(), page.locator("#trace-view").boundingBox()]);
  // The steps list keeps a usable height and shows the failed row inside it, not cut off at its edge.
  expect(list!.height).toBeGreaterThanOrEqual(160);
  expect(box!.y).toBeGreaterThanOrEqual(Math.max(0, list!.y));
  await expect(page.getByRole("button", { name: "Close trace" })).toBeInViewport();
  expect(box!.y + box!.height).toBeLessThanOrEqual(Math.min(640, list!.y + list!.height));
});

// Checked without scrolling: these are the first things a visitor on a phone can tap.
async function coveredParts(page: Page, name: string) {
  const link = page.getByRole("link", { name }).first();
  await expect(link).toBeVisible();
  return link.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [0.1, 0.5, 0.9].filter((part) => {
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height * part);
      return !hit || !el.contains(hit);
    });
  });
}

for (const size of [{ width: 360, height: 640 }, { width: 390, height: 664 }]) {
  test(`the privacy banner leaves Start free clear on a ${size.width}px phone`, async ({ page }) => {
    await page.setViewportSize(size);
    // No slide-in, so the banner is measured where it comes to rest.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const banner = page.getByRole("dialog", { name: "Privacy" });
    await expect(banner).toBeVisible({ timeout: 30_000 });
    // Both answers stay on the banner's first view, at the same size.
    const refuse = banner.getByRole("button", { name: "Only necessary" });
    const accept = banner.getByRole("button", { name: "Accept all" });
    await expect(refuse).toBeInViewport({ ratio: 1 });
    await expect(accept).toBeInViewport({ ratio: 1 });
    const [refuseBox, acceptBox] = [await refuse.boundingBox(), await accept.boundingBox()];
    expect(refuseBox?.height).toBe(acceptBox?.height);
    expect(refuseBox?.width).toBe(acceptBox?.width);
    expect(await coveredParts(page, "Start free")).toEqual([]);
  });
}

test("the demo's sign-up links leave its next step clear on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/demo/project");
  // The cloud app never asks by itself, so answer the banner a local server shows.
  const refuse = page.getByRole("button", { name: "Only necessary" });
  await refuse.click({ timeout: 30_000 });
  await expect(refuse).toBeHidden();
  expect(await coveredParts(page, "See the step that broke")).toEqual([]);
  expect(await coveredParts(page, "Start your own free")).toEqual([]);
});

// These pages cut off everything past the screen edge, so a part that is too wide can't be scrolled to.
for (const [path, parts] of [
  ["/integrations", "section[aria-labelledby='five-title'] :is(button, pre)"],
  ["/docs", "#docs-find-results > li"],
  ["/about", "section[aria-labelledby='about-reach'] :is(h2, p, li)"],
  ["/roadmap", "main :is(h3, p, li)"],
] as const) {
  test(`${path} keeps its text and buttons on the screen of a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(path);
    await expect(page.locator(parts).first()).toBeAttached();
    const cut = await page.locator(parts).evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().right > innerWidth).map((el) => el.textContent?.trim().slice(0, 40)));
    expect(cut).toEqual([]);
  });
}

// Chromium does not know the property that marks Safari on a phone, so the stylesheet is served with one it knows.
for (const path of ["/contact", "/docs", "/demo/project/tracing", "/sign-up"]) {
  test(`${path} has no field small enough for an iPhone to zoom in on`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.route(/\.css(\?|$)/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/-webkit-touch-callout:\s*none/g, "display:block") });
    });
    await page.goto(path);
    const fields = page.locator("input, textarea, select").locator("visible=true");
    await expect(fields.first()).toBeVisible({ timeout: 30_000 });
    const small = await fields.evaluateAll((els) => els.filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).map((el) => el.outerHTML.slice(0, 80)));
    expect(small).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("failed runs in the demo keep their name clear of the red edge on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/demo/project/tracing?status=error");
  const row = page.locator("tr[aria-label]").first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  const gap = await row.evaluate((el) => el.querySelector("td")!.getBoundingClientRect().left - el.getBoundingClientRect().left);
  expect(gap).toBeGreaterThanOrEqual(8);
});
