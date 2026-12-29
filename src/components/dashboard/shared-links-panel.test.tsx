// @vitest-environment node
// Pictures use next/image, which needs plain Node server rendering here.
import { getFunctionName } from "convex/server";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const answers = vi.hoisted(() => ({ canManage: true, links: [] as object[] }));
vi.mock("convex/react", () => ({
  // No project settings, as for anyone who is not an admin.
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) =>
    ({ "sharedTraces:canManage": answers.canManage, "sharedTraces:listForProject": answers.links })[getFunctionName(ref)] ?? null,
  useMutation: () => vi.fn(),
  useAction: () => vi.fn(),
}));

import { ProjectPrivacyControls } from "./project-privacy-controls";

const link = (i: number) => ({ runId: `run-${i}`, token: `t${i}`, createdAt: 1, expiresAt: null, hideContent: false });
const html = () => renderToStaticMarkup(<ProjectPrivacyControls projectId="p1" />);

describe("public share links on the Privacy settings tab", () => {
  beforeEach(() => { answers.canManage = true; answers.links = [link(1)]; });

  it("lists the links with Unshare all for a member who cannot change the rest of the tab", () => {
    expect(html()).toContain("Only a workspace owner or admin");
    expect(html()).toContain("Public share links (1)");
    expect(html()).toContain("run-1");
    expect(html()).toContain("Unshare all");
  });

  it("offers no list and no button to a role that cannot create links", () => {
    answers.canManage = false;
    expect(html()).not.toContain("Unshare all");
    expect(html()).toContain("see or create public share links");
  });

  it("says when there are more links than the list holds", () => {
    answers.links = Array.from({ length: 100 }, (_, i) => link(i));
    expect(html()).toContain("Public share links (100+)");
  });
});
