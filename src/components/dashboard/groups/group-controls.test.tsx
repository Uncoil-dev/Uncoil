import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { GroupControls } from "./group-controls";
import type { GroupView } from "./group-view";

// The time picker asks Convex for the plan; the controls' look does not depend on it.
vi.mock("convex/react", () => ({ useQuery: () => undefined }));

describe("Sessions and Users controls", () => {
  it("use the same plain buttons and fields as Tracing, not all-caps boxes", () => {
    const view = { kind: "session", query: {}, update: () => {}, data: null, rows: [], sort: "lastSeenAt", direction: "desc", now: 0, setNow: () => {},
      draft: "", setDraft: () => {}, searchRef: { current: null }, refresh: () => {}, exportCsv: () => {} } as unknown as GroupView;
    const html = renderToStaticMarkup(<GroupControls view={view} />);
    expect(html).toContain("rounded-md border border-[#262C35]");
    expect(html).not.toContain("uppercase");
  });
});
