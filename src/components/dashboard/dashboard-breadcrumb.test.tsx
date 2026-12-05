import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardBreadcrumb } from "./dashboard-breadcrumb";

function render(path: string) {
  const segments = path.split("/").filter(Boolean);
  return renderToStaticMarkup(
    createElement(DashboardBreadcrumb, { segments, dashboardHref: "/dashboard/p1", sectionHref: `/dashboard/p1/${segments[2]}` }),
  );
}

describe("DashboardBreadcrumb", () => {
  it("is a labelled landmark and hides decorative chevrons", () => {
    const html = render("/dashboard/p1/runs/r9");
    expect(html).toContain('aria-label="Breadcrumb"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("marks only the deepest crumb as the current page", () => {
    const html = render("/dashboard/p1/runs/r9");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page"[^>]*>r9</);
  });

  it("marks the section as current on a section page and the dashboard link at the root", () => {
    expect(render("/dashboard/p1/costs")).toMatch(/aria-current="page"[^>]*>costs</);
    expect(render("/dashboard/p1")).toMatch(/aria-current="page"[^>]*>Dashboard</);
  });
});
