import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// The email provider is external; capture what would be sent.
const sent: Array<{ to: string; text: string; html: string; idempotencyKey?: string }> = [];
vi.mock("@/lib/transactional-email", () => ({
  sendTransactionalEmail: async (message: { to: string; text: string; html: string; idempotencyKey?: string }) => void sent.push(message),
}));

// Auth is an external service here; the route must take the address from it, never from the request.
let recipient: { email: string; name: string } | null = { email: "dev@example.com", name: "Dev" };
vi.mock("@/lib/auth-server", () => ({ fetchAuthQuery: async () => recipient }));

const { POST } = await import("./route");

afterEach(() => {
  sent.length = 0;
  recipient = { email: "dev@example.com", name: "Dev" };
  vi.unstubAllEnvs();
});

describe("POST /api/lifecycle/first-trace", () => {
  it("links to the trace on this deployment's region host", async () => {
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_REGION", "us");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.uncoil.dev");
    const request = new NextRequest("https://us.cloud.uncoil.dev/api/lifecycle/first-trace", {
      method: "POST",
      body: JSON.stringify({ email: "dev@example.com", projectId: "p1", runId: "run 1" }),
    });
    expect((await POST(request)).status).toBe(200);
    expect(sent[0].text).toContain("https://us.cloud.uncoil.dev/dashboard/p1/tracing/run%201");
    expect(sent[0].html).toContain('href="https://us.cloud.uncoil.dev/dashboard/p1/tracing/run%201"');
  });

  it("uses the same idempotency key for different runs in one project", async () => {
    for (const runId of ["run-1", "run-2"]) {
      await POST(new NextRequest("https://us.cloud.uncoil.dev/api/lifecycle/first-trace", {
        method: "POST",
        body: JSON.stringify({ email: "dev@example.com", projectId: "p1", runId }),
      }));
    }
    expect(sent).toHaveLength(2);
    expect(sent[0].idempotencyKey).toBe(sent[1].idempotencyKey);
  });

  it("emails the signed-in user, never an address from the request, and nobody when signed out", async () => {
    const send = () => POST(new NextRequest("https://us.cloud.uncoil.dev/api/lifecycle/first-trace", {
      method: "POST",
      body: JSON.stringify({ email: "someone-else@example.com", projectId: "p1", runId: "run-1" }),
    }));
    expect((await send()).status).toBe(200);
    expect(sent.map((mail) => mail.to)).toEqual(["dev@example.com"]);
    recipient = null;
    expect((await send()).status).toBe(401);
    expect(sent).toHaveLength(1);
  });
});
