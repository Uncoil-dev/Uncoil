import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/dashboard" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname, useParams: () => ({}), useRouter: () => ({ push: () => undefined }) }));
vi.mock("./dashboard-sidebar", () => ({ DashboardSidebar: () => null, EXPANDED_WIDTH: "232px", COLLAPSED_WIDTH: "64px" }));

import { DashboardShell } from "./dashboard-shell";

const SMALL = 'data-density="compact"';

describe("dashboard sizes", () => {
  beforeEach(() => { nav.pathname = "/dashboard"; });

  it.each(["/dashboard", "/dashboard/p1/tracing", "/dashboard/account"])("uses the smaller sizes on %s", (pathname) => {
    nav.pathname = pathname;
    expect(renderToStaticMarkup(<DashboardShell>page</DashboardShell>)).toContain(SMALL);
  });

  it("uses the smaller sizes in the demo project, which shows the real dashboard", () => {
    nav.pathname = "/demo/project/tracing";
    expect(renderToStaticMarkup(<DashboardShell preview demo>page</DashboardShell>)).toContain(SMALL);
  });

  it("keeps the normal sizes in setup", () => {
    nav.pathname = "/onboarding/install";
    expect(renderToStaticMarkup(<DashboardShell preview>page</DashboardShell>)).not.toContain(SMALL);
  });
});
