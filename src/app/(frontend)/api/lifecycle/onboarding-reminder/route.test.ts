import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

// Inngest and auth are external services; capture the scheduled event and choose who is signed in.
const events: Array<{ data: { email: string; projectId: string } }> = [];
vi.mock("@/lib/inngest", () => ({ inngest: { send: async (event: { data: { email: string; projectId: string } }) => void events.push(event) } }));
let recipient: { email: string; name: string } | null = { email: "dev@example.com", name: "Dev" };
vi.mock("@/lib/auth-server", () => ({ fetchAuthQuery: async () => recipient }));

const { POST } = await import("./route");

describe("POST /api/lifecycle/onboarding-reminder", () => {
  it("schedules the reminder for the signed-in user only, never an address from the request", async () => {
    const send = () => POST(new NextRequest("https://eu.cloud.uncoil.dev/api/lifecycle/onboarding-reminder", {
      method: "POST",
      body: JSON.stringify({ email: "someone-else@example.com", projectId: "p1", projectName: "Demo" }),
    }));
    expect((await send()).status).toBe(202);
    expect(events.map((event) => event.data.email)).toEqual(["dev@example.com"]);
    recipient = null;
    expect((await send()).status).toBe(401);
    expect(events).toHaveLength(1);
  });
});
