import { beforeEach, describe, expect, it, vi } from "vitest";

// Only the session, Convex, trace storage and the model call are replaced. The route and the safety rules run as written.
const state = vi.hoisted(() => ({ saved: null as { cause: string; fix: string } | null, reply: "" }));

vi.mock("@/lib/project-route-access", () => ({ denyProjectAccess: async () => null }));
vi.mock("@/lib/convex-server", () => ({
  getAuthedConvexClient: async () => ({
    query: async (name: string) => (name === "explanation" ? state.saved : { runId: "run-1" }),
    mutation: async (name: string, args: { cause?: string; fix?: string }) => (name === "saveExplanation" ? { cause: args.cause, fix: args.fix } : { ok: true, free: false, holdId: null }),
  }),
}));
vi.mock("convex/_generated/api", () => ({ api: { errorGroups: { explanation: "explanation", saveExplanation: "saveExplanation" }, agentRuns: { getByRunIdForViewer: "run" }, evaluators: { startAi: "start" } } }));
vi.mock("@/lib/tinybird", () => ({ getSpansForRun: async () => [{ spanId: "a", spanType: "tool", toolName: "issue_refund", createdAt: "2026-12-18T10:00:00Z", latencyMs: 10, errorType: "ECONNRESET" }] }));
vi.mock("@/lib/project-llm", () => ({ getProjectLlm: async () => null, chatUrl: () => "" }));
vi.mock("@/lib/llm-chain", async (load) => ({ ...(await load<typeof import("@/lib/llm-chain")>()), completeWithFallback: async () => ({ text: state.reply }) }));

process.env.UNCOIL_ASK_AI_API_KEY = "sk-test-key-for-routing";
const { POST } = await import("./route");

const group = { signature: "sig", runId: "run-1", tool: "issue_refund", errorType: "ECONNRESET", message: "read ECONNRESET" };
const post = async (body: object = group) => {
  const response = await POST({ json: async () => body } as never, { params: Promise.resolve({ projectId: "p1" }) });
  return (await response.json()) as { cause?: string; fix?: string; error?: string };
};

beforeEach(() => { state.saved = null; state.reply = ""; });

describe("error group explanation route", () => {
  it("replaces an unsafe saved fix for an uncertain write", async () => {
    state.saved = { cause: "The connection was reset.", fix: "Submit the payment again." };
    const body = await post();
    expect(body.fix).toMatch(/original request status/);
    expect(body.fix).not.toMatch(/submit the payment/i);
  });

  it("replaces an unsafe fix in a fresh model reply before saving it", async () => {
    state.reply = JSON.stringify({ cause: "The refund call lost its connection.", fix: "Retry the refund immediately." });
    const body = await post();
    expect(body.fix).toMatch(/original request status/);
    expect(body.fix).not.toMatch(/immediately/i);
  });

  it("does not trust a lookup-style tool name, for saved or fresh advice", async () => {
    for (const tool of ["get_order", "get_or_create_payment", "check_and_charge"]) {
      state.saved = { cause: "The connection was reset.", fix: "Submit the payment again." };
      const saved = await post({ ...group, tool });
      expect(saved.fix).toMatch(/original request status/);
      expect(saved.fix).not.toMatch(/submit the payment/i);
      state.saved = null;
      state.reply = JSON.stringify({ cause: "The call lost its connection.", fix: "Retry the lookup with backoff." });
      const fresh = await post({ ...group, tool });
      expect(fresh.fix).toMatch(/original request status/);
      expect(fresh.fix).not.toMatch(/retry/i);
    }
  });

  it("does not infer a safe retry from a caller-supplied model label", async () => {
    state.saved = { cause: "c", fix: "Retry with backoff." };
    expect((await post({ ...group, tool: "gpt-4o" })).fix).toMatch(/original request status/);
  });
});
