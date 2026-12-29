// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("convex/react", () => ({ useMutation: () => async () => null }));
const access = vi.hoisted(() => ({ canAdmin: true }));
vi.mock("./project-access", () => ({ useProjectAccess: () => ({ ...access, known: true }), RoleNote: () => "Only a workspace owner or admin" }));

import { ProjectGeneral } from "./project-general-panel";

const show = (canAdmin: boolean, workspace: string | null) => {
  access.canAdmin = canAdmin;
  return renderToStaticMarkup(<ProjectGeneral projectId="mh7f" project={{ name: "retry-test", createdAt: "2026-11-02T10:00:00Z" }} workspace={workspace} />);
};

describe("project general", () => {
  it("shows the name, the id to copy, the age and who can open it", () => {
    const html = show(true, null);
    for (const text of ['value="retry-test"', 'title="mh7f"', ">Copy<", "Nov 2, 2026", "Only you.", "Share it", ">Save<"]) expect(html).toContain(text);
    expect(html).toContain('href="/dashboard/mh7f/settings?tab=members"');
    expect(show(true, "Acme")).toContain("Everyone in Acme.");
  });

  it("lets only an admin rename the project", () => {
    const html = show(false, null);
    expect(html).not.toContain(">Save<");
    expect(html).toContain("readOnly");
    expect(html).toContain("Only a workspace owner or admin");
  });
});
