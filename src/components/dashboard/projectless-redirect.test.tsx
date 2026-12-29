import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ApiKeysProjectlessPage from "@/app/(frontend)/dashboard/api-keys/page";
import BillingProjectlessPage from "@/app/(frontend)/dashboard/billing/page";
import { projectlessHref } from "./projectless-redirect";
import { pickProject } from "./settings/use-settings-project";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => undefined }), useParams: () => ({}) }));
vi.mock("convex/react", () => ({ useQuery: () => undefined }));
vi.mock("@/hooks/use-convex-auth-readiness", () => ({ useConvexAuthReadiness: () => ({ isAuthenticated: false }) }));

const opened = (page: string, last: string | null, projects: string[]) =>
  projectlessHref(page, pickProject(projects.map((_id) => ({ _id })), null, last)?._id ?? null);

describe("a dashboard page opened without a project", () => {
  it("opens the same page of the last project", () => {
    expect(opened("costs", "proj_last", ["proj_a", "proj_last"])).toBe("/dashboard/proj_last/costs");
  });

  it("opens the last project's home for pages without a project version", () => {
    expect(opened("", "proj_last", ["proj_last"])).toBe("/dashboard/proj_last");
  });

  it("opens this account's own project when the browser remembers one from another account", () => {
    expect(opened("settings", "proj_of_someone_else", ["proj_mine"])).toBe("/dashboard/proj_mine/settings");
  });

  it("falls back to the project picker when the account has no project", () => {
    expect(opened("costs", "proj_last", [])).toBe("/dashboard");
  });
});

describe("/dashboard/api-keys without a project", () => {
  it("redirects to a project instead of waiting on a key lookup that never runs", () => {
    const html = renderToStaticMarkup(ApiKeysProjectlessPage());
    expect(html).toContain("Opening your project");
  });
});

describe("/dashboard/billing without a project", () => {
  it("redirects to a project instead of rendering a blank plan card", () => {
    const html = renderToStaticMarkup(BillingProjectlessPage());
    expect(html).toContain("Opening your project");
  });
});
