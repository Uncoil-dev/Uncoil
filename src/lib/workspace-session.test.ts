import { describe, expect, it } from "vitest";
import { workspaceSession } from "./workspace-session";

const token = (claims: object) => `x.${btoa(JSON.stringify(claims))}.x`;
const client = (activeOrganizationId?: string | null) => ({
  other: "kept",
  useSession: () => ({ data: { session: { id: "s1", activeOrganizationId }, user: { id: "u" } }, isPending: false }),
});
const id = (active: string | null | undefined, initialToken?: string) => workspaceSession(client(active), initialToken).useSession().data.session.id;

describe("workspaceSession", () => {
  it("keeps the page's first token while its workspace is active", () => {
    expect(id("acme", token({ sub: "u", org_id: "acme" }))).toBe("s1");
    expect(id(null, token({ sub: "u" }))).toBe("s1");
    expect(id(undefined)).toBe("s1");
  });
  it("asks for a new token when another workspace is active", () => {
    const personal = token({ sub: "u" });
    expect(id("acme", personal)).not.toBe("s1");
    expect(id("acme", personal)).not.toBe(id("beta", personal));
    expect(id(null, token({ sub: "u", org_id: "acme" }))).not.toBe("s1");
  });
  it("leaves the rest of the client and a signed-out session alone", () => {
    expect(workspaceSession(client("acme")).other).toBe("kept");
    const signedOut = { useSession: () => ({ data: null }) };
    expect(workspaceSession(signedOut).useSession()).toEqual({ data: null });
  });
});
