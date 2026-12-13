// @vitest-environment node
// UserAvatar uses next/image, which needs plain Node server rendering here.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const organization = {
  id: "org1",
  name: "Acme",
  slug: "acme",
  members: [
    { id: "m1", userId: "u1", role: "owner", user: { name: "Ada", email: "ada@example.com" } },
    { id: "m2", userId: "u2", role: "member", user: { name: "Bo", email: "bo@example.com" } },
  ],
};

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u1", name: "Ada", email: "ada@example.com" } }, isPending: false }),
    useActiveOrganization: () => ({ data: organization, isPending: false, refetch: vi.fn() }),
    useListOrganizations: () => ({ data: [organization], isPending: false }),
    organization: {},
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("convex/react", () => ({ useQuery: () => [{ _id: "p1", name: "Support agent", planTier: "free" }] }));
// The join-by-domain cards have their own Convex queries; these tests cover the page shell.
vi.mock("./domain-join", () => ({ DomainJoinSetting: () => null, DomainJoinOffer: () => null }));
vi.mock("./saml-sso", () => ({ SamlSetting: () => null, SamlLink: () => null }));

import { ProjectMembers, RoleStrip, TeamHeader, runTeamCall } from "./project-members";
import { OrganizationSettings } from "./organization-settings";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { workspaceSlug } from "@/lib/workspace-slug";

const LIGHT = /bg-white|text-black|border-black|bg-black|divide-black|#f3f2ed|#f7f6f1|#eceae3|border-border/;

describe("team and organization pages", () => {
  it("members page uses the dark palette and no light classes", () => {
    const html = renderToStaticMarkup(createElement(ProjectMembers));
    expect(html).toContain("Bo");
    expect(html).toContain("#0E1115");
    expect(html).not.toMatch(LIGHT);
  });

  it("shows the counters and explains only the roles the team page offers", () => {
    const header = renderToStaticMarkup(createElement(TeamHeader, { people: 3, pending: 2 }));
    expect(header).toMatch(/People<\/p><p[^>]*>3</);
    expect(header).toMatch(/Pending invites<\/p><p[^>]*>2</);
    const roles = renderToStaticMarkup(createElement(RoleStrip));
    expect(roles).toContain("Developer");
    expect(roles).toContain("Annotator");
    expect(roles).not.toContain("Owner");
  });

  it("organization settings uses the dark palette and no light classes", () => {
    const html = renderToStaticMarkup(createElement(OrganizationSettings));
    expect(html).toContain("Support agent");
    expect(html).not.toMatch(LIGHT);
  });

  it("sidebar workspace menu names the active workspace and its plan on the dark palette", () => {
    const html = renderToStaticMarkup(createElement(WorkspaceSwitcher));
    expect(html).toContain("Switch workspace. Current: Acme");
    expect(html).toContain("Free");
    expect(html).not.toMatch(LIGHT);
  });

  it("gives every new workspace an address-safe slug, even from a name with no letters", () => {
    expect(workspaceSlug("Acme Labs!", "x1y2")).toBe("acme-labs-x1y2");
    expect(workspaceSlug("???", "x1y2")).toBe("workspace-x1y2");
  });

  it("turns a rejected or failed team call into a message instead of an unhandled rejection", async () => {
    await expect(runTeamCall(() => Promise.reject(new Error("offline")), "Could not remove them.")).resolves.toEqual({
      data: null,
      error: "Could not remove them. Check your connection and try again.",
    });
    await expect(runTeamCall(async () => ({ error: { message: "Not allowed" } }), "Could not remove them.")).resolves.toMatchObject({ error: "Not allowed" });
    await expect(runTeamCall(async () => ({ data: { id: "x" } }), "fail")).resolves.toEqual({ data: { id: "x" }, error: null });
  });
});
