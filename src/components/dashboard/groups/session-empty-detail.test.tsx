import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SessionEmptyDetail } from "./session-empty-detail";
import { SessionsView } from "./sessions-view";
import type { GroupView } from "./group-view";

// The time picker asks Convex for the plan; the page layout does not depend on it.
vi.mock("convex/react", () => ({ useQuery: () => undefined }));

describe("SessionEmptyDetail", () => {
  it("uses the dark dashboard background and tells the visitor to pick a session", () => {
    const html = renderToStaticMarkup(<SessionEmptyDetail />);
    expect(html).toContain("bg-[#090909]");
    expect(html).not.toMatch(/bg-\[#ECEAE3\]/i);
    expect(html).toContain("Pick a session to see its runs");
  });
});

describe("Sessions page with no sessions", () => {
  it("gives the empty state the whole width, without the pick-a-session pane", () => {
    const view = { basePath: "/dashboard/p1", kind: "session", data: { rows: [], environments: [] }, sort: "lastSeenAt", direction: "desc", rows: [], filters: [], selected: null, fresh: new Set(), clock: 0, searchRef: { current: null }, query: {}, draft: "", page: 0, pageCount: 1, total: 0, pageSize: 50 } as unknown as GroupView;
    const html = renderToStaticMarkup(<SessionsView view={view} />);
    expect(html).toContain("Follow one user through a whole conversation");
    expect(html).not.toContain("Pick a session to see its runs");
    expect(html).not.toContain("lg:grid-cols-[minmax(320px,400px)");
  });
});
