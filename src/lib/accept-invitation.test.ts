import { expect, test } from "vitest";
import { acceptInvitationAndOpen, type InvitationClient } from "./accept-invitation";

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
