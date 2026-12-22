import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { HeldHistoryLine } from "./upgrade-banner";

it("names the last safe day in UTC and how to keep older runs", () => {
  const held = { planTier: "team" as const, until: Date.UTC(2027, 1, 10), days: 30 };
  const html = renderToStaticMarkup(<HeldHistoryLine held={held} billingHref="/dashboard/p1/billing" />);
  expect(html).toContain("shows 30 days of history");
  expect(html).toContain("deleted after Feb 9, 2027");
  // The dashboard repaints Tailwind's black and white, which made this line unreadable on its yellow ground.
  expect(html).not.toMatch(/(text|bg)-(black|white)/);
  expect(html).toContain('href="/dashboard/p1/billing"');
  expect(renderToStaticMarkup(<HeldHistoryLine held={held} billingHref={null} />)).not.toContain("href");
});
