import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const reportBrowserCrash = vi.fn();
vi.mock("@/lib/report-browser-crash", () => ({ reportBrowserCrash }));

const { AlertsBoundary } = await import("./alerts-boundary");

describe("AlertsBoundary", () => {
  it("shows the error text with a retry button and reports the crash once", () => {
    const boundary = new AlertsBoundary({ children: null });
    const error = new Error("query failed");
    // React applies the derived state and then calls componentDidCatch when a child throws.
    boundary.state = AlertsBoundary.getDerivedStateFromError();
    boundary.componentDidCatch(error);

    const html = renderToStaticMarkup(boundary.render());
    expect(html).toContain("Alerts could not load. Try again, and contact support if it keeps happening");
    expect(html).not.toContain("being set up");
    expect(html).toContain("Try again</button>");
    expect(reportBrowserCrash).toHaveBeenCalledTimes(1);
    expect(reportBrowserCrash).toHaveBeenCalledWith(error);
  });
});
