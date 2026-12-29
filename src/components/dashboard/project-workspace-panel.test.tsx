// @vitest-environment node
// UserAvatar uses next/image, which needs plain Node server rendering here.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Id } from "../../../convex/_generated/dataModel";

const state = vi.hoisted(() => ({ result: undefined as unknown }));
vi.mock("convex/react", () => ({ useQuery: () => state.result, useMutation: () => vi.fn() }));
vi.mock("@/lib/auth-client", () => ({ authClient: { organization: {}, useActiveOrganization: () => ({ data: { id: "o1", name: "Acme" } }) } }));

import { MoveReview, ProjectWorkspacePanel } from "./project-workspace-panel";

const review = (result: unknown) => {
  state.result = result;
  return renderToStaticMarkup(createElement(MoveReview, { projectId: "p1" as Id<"projects">, projectName: "Bot", target: { organizationId: "o1", name: "Acme" } }));
};
const moveButton = (html: string) => /<button[^>]*>Move to Acme<\/button>/.exec(html)?.[0];

describe("moving a project into a workspace", () => {
  it("names everyone who gains access and says it can't be undone, before the button", () => {
    const html = review({ people: [{ userId: "u2", name: "Bo", email: "bo@acme.com", role: "viewer" }], more: false, nameTaken: false, paysForChecks: false });
    for (const text of ["bo@acme.com", "Viewer", "it still uses your plan and counts toward your limits until an owner or admin of Acme deletes it", "You can&#x27;t move it back"]) expect(html.indexOf(text)).toBeGreaterThan(0);
    expect(html.indexOf("You can&#x27;t move it back")).toBeLessThan(html.indexOf("Move to Acme"));
    expect(moveButton(html)).not.toContain('disabled=""');
  });

  it("offers no move until the people are known, and blocks one when the name is taken", () => {
    expect(moveButton(review(undefined))).toBeUndefined();
    expect(moveButton(review(null))).toBeUndefined();
    expect(moveButton(review({ people: [], more: false, nameTaken: true, paysForChecks: false }))).toContain('disabled=""');
    const paying = review({ people: [], more: false, nameTaken: false, paysForChecks: true });
    expect(moveButton(paying)).toContain('disabled=""');
    expect(paying).toContain("extra monthly AI checks under Billing and usage first");
  });

  it("says when the project moves to the plan of the workspace's creator, and blocks it when that plan is full", () => {
    const covered = { people: [], more: false, nameTaken: false, paysForChecks: false, covered: true, limitProblem: null };
    const html = review(covered);
    expect(html).toContain("moves to the plan of the person who created Acme");
    expect(html).not.toContain("your plan");
    expect(moveButton(html)).not.toContain('disabled=""');
    const full = review({ ...covered, limitProblem: "All projects are used." });
    expect(full).toContain("All projects are used.");
    expect(moveButton(full)).toContain('disabled=""');
  });

  it("points to workspace settings for a project that is already in a workspace", () => {
    state.result = undefined;
    const html = renderToStaticMarkup(createElement(ProjectWorkspacePanel, { projectId: "p1", projectName: "Bot", workspaceId: "o1" }));
    expect(html).toContain("Acme");
    expect(html).toContain("/dashboard/organization-settings");
    expect(html).not.toContain("Create workspace");
  });
});
