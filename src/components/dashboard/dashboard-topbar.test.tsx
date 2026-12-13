import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/p1/api-keys",
  useRouter: () => ({ push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ projectId: "p1" }),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("convex/react", () => ({ useQuery: () => undefined, useMutation: () => async () => {} }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }), useListOrganizations: () => ({ data: [] }), useActiveOrganization: () => ({ data: null }), organization: {} } }));

// Setup links read browser storage, which a server render does not have.
vi.mock("@/lib/onboarding-navigation", () => ({ getOnboardingHref: () => "/onboarding" }));
vi.mock("@/lib/onboarding-client-state", () => ({ hasDismissedOnboarding: () => true, setReturnPath: () => {} }));

const { DashboardTopbar } = await import("./dashboard-topbar");

describe("DashboardTopbar", () => {
  it("puts the page title in the single header row instead of a breadcrumb bar over a big title", () => {
    const html = renderToStaticMarkup(createElement(DashboardTopbar, { title: "API Keys", description: "Manage keys." }));
    const header = html.slice(0, html.indexOf("</header>"));
    expect(header).toContain("uncoil-page-title");
    expect(header).toContain("Manage keys.");
    expect(html).not.toContain('aria-label="Breadcrumb"');
    expect(html.match(/uncoil-page-title/g)).toHaveLength(1);
  });
});
