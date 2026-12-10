import { expect, test } from "@playwright/test";

// The real trace in the homepage's works-with section must sit inside the page padding on every
// phone width and for every example run: nothing in it may reach past the screen's right edge,
// unless a scrolling or clipping box of its own contains it.
for (const width of [320, 360, 390, 430]) {
  for (const id of ["empty", "timeout"]) {
    test(`works-with trace fits a ${width}px screen (${id})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?case=${id}`);
      {
        await page.locator("#works-with").scrollIntoViewIfNeeded();
        const over = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const section = document.getElementById("works-with")!;
          const pad = parseFloat(getComputedStyle(section).paddingLeft);
          const out: string[] = [];
          for (const el of section.querySelectorAll("*")) {
            if (el.closest("canvas,[aria-hidden=true],.invisible,.sr-only") || el.tagName === "STYLE") continue;
            const r = el.getBoundingClientRect();
            if (!r.width) continue;
            let clip: DOMRect | null = null;
            for (let a = el.parentElement; a && a !== section; a = a.parentElement) {
              if (getComputedStyle(a).overflowX !== "visible") {
                clip = a.getBoundingClientRect();
                break;
              }
            }
            const right = clip ? Math.min(r.right, clip.right) : r.right;
            if (right > vw - pad + 0.5 || r.left < -0.5) out.push(`${el.tagName} ${r.left}..${r.right}`);
          }
          if (document.documentElement.scrollWidth > vw) out.push("the page scrolls sideways");
          return out;
        });
        expect(over).toEqual([]);
      }
    });
  }
}
