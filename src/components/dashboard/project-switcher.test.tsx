import { createElement, Fragment, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const data = vi.hoisted(() => ({ projects: [] as { _id: string; name: string }[], overview: undefined as unknown, projectId: undefined as string | undefined }));
vi.mock("convex/react", () => ({ useQuery: () => data.projects }));
vi.mock("@/hooks/use-projects-overview", () => ({ useProjectsOverview: () => ({ data: data.overview }) }));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useListOrganizations: () => ({ data: [] }),
    useActiveOrganization: () => ({ data: null }),
    organization: {},
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), useParams: () => ({ projectId: data.projectId }) }));
// Render the menu open and inline so its items show up in static markup.
vi.mock("@radix-ui/react-dropdown-menu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@radix-ui/react-dropdown-menu")>();
  return {
    ...actual,
    Root: (props: ComponentProps<typeof actual.Root>) => createElement(actual.Root, { ...props, open: true }),
    Portal: ({ children }: { children?: ReactNode }) => createElement(Fragment, null, children),
  };
});

const { ProjectSwitcher } = await import("./project-switcher");

describe("ProjectSwitcher", () => {
  it("tells a new account how to create its first project", () => {
    const html = renderToStaticMarkup(createElement(ProjectSwitcher));
    expect(html).toContain("No projects yet. Use New project below to start.");
  });

  it("stays closed on the start screen while there is no project, and stands open once there is one", () => {
    expect(renderToStaticMarkup(createElement(ProjectSwitcher, { standing: true }))).not.toContain("New project");
    data.projects = [{ _id: "a", name: "billing" }];
    expect(renderToStaticMarkup(createElement(ProjectSwitcher, { standing: true }))).toContain("New project");
    data.projects = [];
  });

  it("keeps workspaces out of the way for someone with only a personal workspace", () => {
    const html = renderToStaticMarkup(createElement(ProjectSwitcher));
    expect(html).not.toContain("Workspace");
    expect(html).not.toContain(">Personal<");
    expect(html).not.toContain("New workspace");
  });

  it("lists every project once by name with its state in words, and marks the open one", () => {
    const last = { runId: "r", at: "2026-12-10T10:00:00Z", state: "finished", steps: 1, preview: "", name: "" };
    Object.assign(data, {
      projectId: "b",
      projects: [{ _id: "b", name: "support" }, { _id: "a", name: "billing" }, { _id: "c", name: "old" }],
      overview: { now: Date.parse("2026-12-25T10:00:00Z"), projects: [{ projectId: "b", failed: 3 }, { projectId: "a", failed: 0, last: { ...last, at: "2026-12-25T09:59:00Z" } }, { projectId: "c", failed: 0, last }] },
    });
    const html = renderToStaticMarkup(createElement(ProjectSwitcher));
    expect(html).not.toMatch(/recent/i);
    expect([...html.matchAll(/href="\/dashboard\/([abc])"/g)].map((m) => m[1])).toEqual(["a", "c", "b"]);
    expect(html).toContain("3 failed");
    expect(html).toContain("quiet");
    expect(html).toMatch(/<a[^>]*(aria-current="page"[^>]*href="\/dashboard\/b"|href="\/dashboard\/b"[^>]*aria-current="page")/);
    expect(html).not.toContain("Find a project by name");
    data.projects = Array.from({ length: 11 }, (_, i) => ({ _id: `p${i}`, name: `agent-${i}` }));
    expect(renderToStaticMarkup(createElement(ProjectSwitcher))).toContain("Find a project by name");
  });
});
