// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const page = vi.hoisted(() => ({ params: {} as { projectId?: string }, route: undefined as unknown, provider: true }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useParams: () => page.params, usePathname: () => "/dashboard/cut/tracing" }));
// As in Convex: there is no client without a provider, and reading a failed query throws.
vi.mock("convex/react", () => ({
  useConvex: () => (page.provider ? { watchQuery: () => ({ onUpdate: () => () => {}, localQueryResult: () => { if (page.route instanceof Error) throw page.route; return page.route; } }) } : undefined),
}));

const { default: SiteError } = await import("./error");
const { default: DashboardError } = await import("./dashboard/error");
const render = (params: { projectId?: string }, route?: unknown) => {
  Object.assign(page, { params, route });
  const props = { error: new Error("ArgumentValidationError"), reset: () => {} };
  return [renderToStaticMarkup(<SiteError {...props} />), renderToStaticMarkup(<DashboardError {...props} />)];
};

it("a dashboard link to no project says so, without blaming us or offering another try", () => {
  for (const html of render({ projectId: "cut" }, { status: "not_found", projectId: null })) {
    expect(html).toContain("Project not found");
    expect(html).toContain("missing a few characters");
    expect(html).toContain('href="/dashboard"');
    expect(html).not.toContain("Try again");
  }
});

it("every other crash keeps the error page", () => {
  const crashes: [{ projectId?: string }, unknown?][] = [
    [{}], [{ projectId: "p1" }, undefined], [{ projectId: "p1" }, new Error("down")], [{ projectId: "p1" }, { status: "ready" }],
    [{ projectId: "p1" }, { status: "not_found", workspaceId: "org" }],
  ];
  for (const crash of crashes) for (const html of render(...crash)) {
    expect(html).toContain("Try again");
    expect(html).not.toContain("Project not found");
  }
});

it("a crash on a site without a Convex client keeps the error page", () => {
  page.provider = false;
  for (const html of render({ projectId: "p1" })) expect(html).toContain("Try again");
  page.provider = true;
});
