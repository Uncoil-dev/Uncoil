import { expect, test } from "vitest";
import { acceptInvitationAndOpen, invitationProblem, NOT_OPEN, WORKSPACE_FULL, WRONG_ACCOUNT, type InvitationClient } from "./accept-invitation";

function client(overrides: Partial<InvitationClient> = {}) {
  const calls: string[] = [];
  const fake: InvitationClient = {
    getInvitation: async () => ({ data: { organizationId: "org_1" } }),
    acceptInvitation: async () => { calls.push("accept"); return { data: {} }; },
    setActive: async ({ organizationId }) => { calls.push(`active:${organizationId}`); },
    ...overrides,
  };
  return { fake, calls };
}

test("an accepted invitation makes its workspace active, then opens the dashboard", async () => {
  const { fake, calls } = client();
  const opened: string[] = [];
  const message = await acceptInvitationAndOpen(fake, "inv_1", (path) => { calls.push(`open:${path}`); opened.push(path); });
  expect(message).toBeNull();
  expect(calls).toEqual(["accept", "active:org_1", "open:/dashboard"]);
});

test("a refused invitation stays on the page with a plain reason", async () => {
  const { fake } = client({ acceptInvitation: async () => ({ error: { message: "You are not the recipient of the invitation (email mismatch)" } }) });
  const opened: string[] = [];
  const message = await acceptInvitationAndOpen(fake, "inv_1", (path) => opened.push(path));
  expect(message).toBe("This invitation belongs to a different account. Sign out and use the invited email address.");
  expect(opened).toEqual([]);
});

test("a full workspace is not blamed on the invited person's account", async () => {
  const { fake } = client({ acceptInvitation: async () => ({ error: { code: "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED", message: "Organization membership limit reached" } }) });
  expect(await acceptInvitationAndOpen(fake, "inv_1", () => {})).toBe(WORKSPACE_FULL);
});

test.each([
  [{ code: "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION", message: "You are not the recipient of the invitation" }, WRONG_ACCOUNT],
  [{ code: "INVITATION_NOT_FOUND", message: "Invitation not found" }, NOT_OPEN],
])("an invitation that cannot be looked up says why: %o", async (error, why) => {
  const { fake, calls } = client({ getInvitation: async () => ({ error }) });
  expect(await acceptInvitationAndOpen(fake, "inv_1", () => {})).toBe(why);
  expect(calls).toEqual([]);
});

test("a lookup that failed on our side does not call the invitation used", () => {
  expect(invitationProblem({ message: "Failed to fetch" })).toMatch(/could not reach Uncoil/);
  expect(invitationProblem({})).toMatch(/Try again in a minute/);
});
