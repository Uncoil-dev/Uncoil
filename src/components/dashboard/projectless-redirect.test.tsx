import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ApiKeysProjectlessPage from "@/app/(frontend)/dashboard/api-keys/page";
import BillingProjectlessPage from "@/app/(frontend)/dashboard/billing/page";
import { projectlessHref } from "./projectless-redirect";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => undefined }) }));

const storage = (value: string | null) => ({ getItem: (key: string) => (key === "uncoil.lastProjectId" ? value : null) });

describe("projectlessHref", () => {
  it("opens the same page of the last project", () => {
    expect(projectlessHref("costs", storage("proj_last"))).toBe("/dashboard/proj_last/costs");
  });

  it("opens the last project's home for pages without a project version", () => {
    expect(projectlessHref("", storage("proj_last"))).toBe("/dashboard/proj_last");
  });

  it("falls back to the project picker with no usable last project", () => {
    expect(projectlessHref("costs", storage(null))).toBe("/dashboard");
    expect(projectlessHref("costs", storage("no-project"))).toBe("/dashboard");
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
