/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

afterEach(() => vi.restoreAllMocks());

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Acme", clerkUserId: "owner", apiKeyHash: "h", apiKeyPrefix: "uncoil_sk_live_", apiKeyLast4: "abcd", createdAt: 0, redactionEnabled: true, redactionRules: ["email"] } as never));
  await t.run((ctx) => ctx.db.insert("agentRuns", { runId: "r1", status: "failed", spanCount: 1, totalCostUsd: 0.02, startedAt: "2026-12-09T10:00:00Z", projectId }));
  return { t, projectId, owner: t.withIdentity({ subject: "owner", tokenIdentifier: "t|owner" }), outsider: t.withIdentity({ subject: "other", tokenIdentifier: "t|other" }) };
}

test("settings show the host and whether it is signed, never the address or secret", async () => {
  const { owner, projectId } = await setup();
  await owner.mutation(api.runWebhook.save, { projectId, url: "https://hooks.example.com/in?token=abc", secret: "a-long-shared-secret" });
  const settings = await owner.query(api.runWebhook.getSettings, { projectId });
  expect(settings).toEqual({ configured: true, host: "hooks.example.com", signed: true });
  expect(JSON.stringify(settings)).not.toMatch(/token=abc|shared-secret/);
  await owner.mutation(api.runWebhook.save, { projectId, url: "" });
  expect(await owner.query(api.runWebhook.getSettings, { projectId })).toEqual({ configured: false, host: null, signed: false });
});

test("only a project admin can change the endpoint, and private addresses are refused", async () => {
  const { owner, outsider, projectId } = await setup();
  await expect(outsider.mutation(api.runWebhook.save, { projectId, url: "https://example.com/x" })).rejects.toThrow();
  await expect(owner.mutation(api.runWebhook.save, { projectId, url: "http://localhost:3000/x" })).rejects.toThrow(/public https/);
});

test("send posts a signed, scrubbed run to the saved endpoint", async () => {
  const { owner, projectId } = await setup();
  await owner.mutation(api.runWebhook.save, { projectId, url: "https://hooks.example.com/in", secret: "a-long-shared-secret" });
  const calls: { url: string; init: RequestInit }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.startsWith("https://cloudflare-dns.com")) return new Response(JSON.stringify({ Answer: url.includes("type=A&") || url.endsWith("type=A") ? [{ type: 1, data: "93.184.216.34" }] : [] }), { status: 200 });
    calls.push({ url, init: init! });
    return new Response("ok", { status: 200 });
  });
  const result = await owner.action(api.runWebhook.send, { projectId, runId: "r1", spans: [{ spanId: "s1", input: JSON.stringify({ prompt: "mail a@b.io", apiKey: "k" }) }] });
  expect(result).toEqual({ ok: true, status: 200 });
  expect(calls).toHaveLength(1);
  const headers = calls[0].init.headers as Record<string, string>;
  expect(headers["X-Uncoil-Signature"]).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
  const body = JSON.parse(String(calls[0].init.body));
  expect(body).toMatchObject({ event: "run.exported", run: { id: "r1", status: "failed" } });
  expect(body.spans[0].input).toEqual({ prompt: "mail [REDACTED_EMAIL]" });
  expect(String(calls[0].init.body)).not.toMatch(/a-long-shared-secret|apiKey/);
});

test("send fails clearly when no endpoint is saved or the caller is not on the project", async () => {
  const { owner, outsider, projectId } = await setup();
  await expect(owner.action(api.runWebhook.send, { projectId, runId: "r1", spans: [] })).rejects.toThrow(/Add an endpoint/);
  await expect(outsider.action(api.runWebhook.send, { projectId, runId: "r1", spans: [] })).rejects.toThrow();
});
