import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted((): { value: unknown } => ({ value: null }));
vi.mock("convex/react", () => ({ useQuery: () => state.value }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/p1", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/use-convex-auth-readiness", () => ({ useConvexAuthReadiness: () => ({ isAuthenticated: true }) }));
vi.mock("@/components/dashboard/project-access", () => ({ useProjectAccess: () => ({ canPay: true, known: true }), RoleNote: () => null }));
vi.mock("@/hooks/use-day-usage", () => ({ useDayUsage: () => null }));
vi.mock("@/hooks/use-monthly-usage", () => ({ useMonthlyUsage: () => ({ spans: 60_000, planTier: "free", trialAvailable: true }) }));

import { LatePaymentNotice } from "./late-payment-notice";
import { UpgradeBanner } from "./upgrade-banner";

const DAY = 86_400_000;
beforeEach(() => { state.value = null; });

it("is hidden without an open payment, and the upgrade banner works as before", () => {
  expect(renderToStaticMarkup(<LatePaymentNotice projectId="p1" />)).toBe("");
  expect(renderToStaticMarkup(<UpgradeBanner projectId="p1" />)).toContain("Upgrade to Pro");
});

it("says when the plan ends and offers the card, in place of an upgrade that would be refused", () => {
  state.value = { status: "past_due", planTier: "pro", pastDueSince: Date.now() - DAY };
  const html = renderToStaticMarkup(<LatePaymentNotice projectId="p1" />);
  expect(html).toContain("Your last payment for Pro failed.");
  expect(html).toContain("your account moves to Free");
  expect(html).toContain("Update card");
  expect(html).not.toMatch(/text-black|bg-white/);
  state.value = { status: "past_due", planTier: "pro", pastDueSince: Date.now() - 8 * DAY };
  expect(renderToStaticMarkup(<LatePaymentNotice />)).toContain("Your account is on Free now.");
  expect(renderToStaticMarkup(<UpgradeBanner projectId="p1" />)).toBe("");
});
