// @vitest-environment node
// next/image and next/link need plain Node server rendering here.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const people = vi.hoisted(() => ({ me: "u1" }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: { user: { id: people.me } } }), organization: {} } }));

import { LeaveFacts, LeaveWorkspace, leaveFacts, leaveWorkspace } from "./leave-workspace";

const member = (id: string, role = "member") => ({ id: `m-${id}`, userId: id, role, user: { name: `Name ${id}`, email: `${id}@example.com` } });
const project = (name: string, over: Partial<Parameters<typeof leaveFacts>[0][number]> = {}) =>
  ({ _id: name, name, clerkOrgId: "acme", ownerId: "u1", workspacePlanOwnerId: null, aiCheckLevel: 0, ...over });
const show = (projects: Parameters<typeof leaveFacts>[0], role = "member") =>
  renderToStaticMarkup(<LeaveFacts facts={leaveFacts(projects, { userId: "u1", role })} workspace="Acme" />);

describe("the way out on the Members page", () => {
  it("is there for every role, but not for the only person in a workspace", () => {
    for (const role of ["owner", "admin", "member", "annotator", "viewer"]) {
      expect(renderToStaticMarkup(<LeaveWorkspace workspace={{ id: "acme", name: "Acme", members: [member("u1", role), member("u2")] }} />), role).toContain("<button");
    }
    const alone = renderToStaticMarkup(<LeaveWorkspace workspace={{ id: "acme", name: "Acme", members: [member("u1", "owner")] }} />);
    expect(alone).not.toContain("<button");
    expect(alone).toContain("Invite someone who can take it over");
  });
});

describe("what the box says before leaving", () => {
  it("names the projects that stay and keep using the leaver's plan", () => {
    const html = show([project("Bot"), project("Covered", { workspacePlanOwnerId: "boss" }), project("Theirs", { ownerId: "u2" })]);
    expect(html).toContain("Bot and Covered</span> stay in Acme");
    expect(html).toContain("Bot still uses your plan and counts toward your limits");
    expect(html).not.toContain("Theirs");
  });

  it("tells the person whose plan covers the workspace that teammates lose it", () => {
    expect(show([project("Theirs", { ownerId: "u2", workspacePlanOwnerId: "u1" })], "owner")).toContain("Your plan no longer covers Theirs");
  });

  it("warns about extra AI checks to anyone who may have bought them, without saying who did", () => {
    const theirs = project("Theirs", { ownerId: "u2", aiCheckLevel: 5_000 });
    for (const role of ["owner", "admin"]) expect(show([theirs], role), role).toContain("Theirs has extra monthly AI checks. If you bought them");
    expect(show([theirs], "member")).not.toContain("AI checks");
    expect(show([project("Bot", { aiCheckLevel: 5_000 })], "member")).toContain("Bot has extra monthly AI checks");
  });

  it("tells owners only that seats and company sign-in can hang on their plan", () => {
    expect(show([], "owner")).toContain("company sign-in can stop");
    expect(show([], "admin")).not.toContain("company sign-in");
  });
});

describe("leaving", () => {
  const client = (problems: { role?: string; leave?: string } = {}) => {
    const calls: string[] = [];
    const answer = (name: string, message?: string) => { calls.push(name); return Promise.resolve(message ? { error: { message } } : {}); };
    return { calls, updateMemberRole: ({ memberId, role }: { memberId: string; role: string }) => answer(`${memberId} ${role}`, problems.role), leave: () => answer("leave", problems.leave) };
  };

  it("hands the workspace over before the only owner goes, and stays when that fails", async () => {
    const fine = client();
    expect(await leaveWorkspace(fine, "acme", member("u2"))).toBeNull();
    expect(fine.calls).toEqual(["m-u2 owner", "leave"]);
    const refused = client({ role: "Not allowed" });
    expect(await leaveWorkspace(refused, "acme", member("u2"))).toBe("Not allowed");
    expect(refused.calls).toEqual(["m-u2 owner"]);
  });

  it("says that the new owner stays one when only the leaving fails", async () => {
    expect(await leaveWorkspace(client({ leave: "Try later." }), "acme", member("u2"))).toBe("Name u2 is an owner now, but you have not left yet. Try later.");
  });
});
