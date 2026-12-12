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
vi.mock("convex/react", () => ({ useQuery: () => [{ _id: "p1", name: "Support agent", planTier: "free" }] }));
// The join-by-domain cards have their own Convex queries; these tests cover the page shell.
vi.mock("./domain-join", () => ({ DomainJoinSetting: () => null, DomainJoinOffer: () => null }));
vi.mock("./saml-sso", () => ({ SamlSetting: () => null, SamlLink: () => null }));

import { ProjectMembers, RoleStrip, TeamHeader, runTeamCall } from "./project-members";
import { OrganizationSettings } from "./organization-settings";
import { OrganizationWorkspace } from "./organization-workspace";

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

  it("organization workspace settings link uses the dark palette", () => {
    const html = renderToStaticMarkup(createElement(OrganizationWorkspace));
    expect(html).toContain("Organization settings");
    expect(html).not.toMatch(LIGHT);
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
