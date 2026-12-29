// @vitest-environment node
// Pictures use next/image, which needs plain Node server rendering here.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/dashboard", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useParams: () => ({}),
  useRouter: () => ({ push: () => undefined }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("./dashboard-sidebar", () => ({ DashboardSidebar: () => "dashboard menu", EXPANDED_WIDTH: "232px", COLLAPSED_WIDTH: "64px" }));
vi.mock("./settings/settings-sidebar", () => ({ SettingsSidebar: () => "settings menu" }));

import { DashboardShell } from "./dashboard-shell";

const SMALL = 'data-density="compact"';

beforeEach(() => { nav.pathname = "/dashboard"; nav.search = ""; });

describe("dashboard sizes", () => {
  it.each(["/dashboard", "/dashboard/p1/tracing", "/dashboard/account"])("uses the smaller sizes on %s", (pathname) => {
    nav.pathname = pathname;
    expect(renderToStaticMarkup(<DashboardShell>page</DashboardShell>)).toContain(SMALL);
  });

  it("uses the smaller sizes in the demo project, which shows the real dashboard", () => {
    nav.pathname = "/demo/project/tracing";
    expect(renderToStaticMarkup(<DashboardShell preview demo>page</DashboardShell>)).toContain(SMALL);
  });
});

describe("settings menu", () => {
  it.each(["/dashboard/p1/settings", "/dashboard/account", "/dashboard/organization-settings"])("takes the place of the dashboard menu on %s", (pathname) => {
    nav.pathname = pathname;
    const html = renderToStaticMarkup(<DashboardShell>page</DashboardShell>);
    expect(html).toContain("settings menu");
    expect(html).not.toContain("dashboard menu");
  });

  it("stays away from every other page, the demo and previews", () => {
    nav.pathname = "/dashboard/p1/tracing";
    expect(renderToStaticMarkup(<DashboardShell>page</DashboardShell>)).toContain("dashboard menu");
    nav.pathname = "/dashboard/p1/settings";
    expect(renderToStaticMarkup(<DashboardShell preview>page</DashboardShell>)).toContain("dashboard menu");
    expect(renderToStaticMarkup(<DashboardShell preview demo>page</DashboardShell>)).toContain("dashboard menu");
  });
});
