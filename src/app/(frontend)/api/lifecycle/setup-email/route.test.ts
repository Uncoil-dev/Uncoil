import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// The email provider and auth are external; capture what would be sent.
const sent: Array<{ to: string; text: string; html: string; idempotencyKey?: string }> = [];
vi.mock("@/lib/transactional-email", () => ({
  sendTransactionalEmail: async (message: { to: string; text: string; html: string; idempotencyKey?: string }) => void sent.push(message),
}));
let recipient: { email: string; name: string } | null = { email: "dev@example.com", name: "Dev" };
vi.mock("@/lib/auth-server", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    fetchAuthQuery: async (query: Parameters<typeof getFunctionName>[0]) =>
      getFunctionName(query) === "projects:getProjectById" ? { name: "Refund agent" } : recipient,
  };
});

const { POST } = await import("./route");
const call = (body: unknown) => POST(new NextRequest("https://www.uncoil.dev/api/lifecycle/setup-email", { method: "POST", body: JSON.stringify(body) }));

afterEach(() => {
  sent.length = 0;
  recipient = { email: "dev@example.com", name: "Dev" };
});

describe("POST /api/lifecycle/setup-email", () => {
  it("sends the setup prompt to the session address, ignoring any address in the request", async () => {
    expect((await call({ projectId: "p1", lang: "typescript", email: "someone-else@example.com" })).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("dev@example.com");
    expect(sent[0].text).toContain("npm install \"@uncoil.dev/sdk\"");
    expect(sent[0].text).toContain("/dashboard/p1/tracing");
    expect(sent[0].text).toContain('choose the project "Refund agent"');
    expect(sent[0].html).not.toContain("someone-else@example.com");
  });

  it("covers both languages when the request names none it knows", async () => {
    for (const lang of ["both", undefined, "ruby"]) await call({ projectId: "p1", lang });
    expect(sent).toHaveLength(3);
    for (const message of sent) {
      expect(message.text).toContain("pip install");
      expect(message.text).toContain("npm install \"@uncoil.dev/sdk\"");
    }
  });

  it("sends nothing when the project is not the signed-in user's", async () => {
    recipient = null;
    expect((await call({ projectId: "p1" })).status).toBe(401);
    expect(sent).toHaveLength(0);
  });
});
