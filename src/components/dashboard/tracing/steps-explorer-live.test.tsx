// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StepsExplorer } from "./steps-explorer";

vi.mock("./saved-views", () => ({ SavedViews: () => null }));
vi.mock("./time-range-picker", () => ({ RANGES: [], TimeRangePicker: () => null }));

describe("StepsExplorer", () => {
  it("renders the Live control in the toolbar", () => {
    vi.stubGlobal("window", { location: { search: "", pathname: "/steps" }, innerWidth: 1200 });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    const html = renderToStaticMarkup(createElement(StepsExplorer, { projectId: "p1", initialQuery: {} }));
    expect(html).toMatch(/aria-pressed="true"[\s\S]*Live/);
  });
});
