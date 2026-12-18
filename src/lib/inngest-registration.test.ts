import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkInngestRegistration, hashSigningKey, registeredIdsFor } from "./inngest-registration";
import { inngest } from "./inngest";
import { inngestFunctions } from "@/inngest/functions";

const SIGNING_KEY = `signkey-prod-${"ab".repeat(16)}`; // a made-up key for the hash check
// Includes the extra "-failure" function Inngest registers for each job with onFailure.
const servedIds = registeredIdsFor(inngestFunctions);
const notArchived = "0001-01-01T00:00:00Z";

function inngestServer(functions: unknown, status = 200) {
  const calls: { url: string; auth: string | null }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, auth: new Headers(init?.headers).get("authorization") });
    return new Response(JSON.stringify(functions), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const check = (fetchImpl: typeof fetch) =>
  checkInngestRegistration({ baseUrl: "http://inngest:8288/", signingKey: SIGNING_KEY, fetchImpl });

describe("checkInngestRegistration", () => {
  it("is ok when the server has every served job", async () => {
    const server = inngestServer(servedIds.map((id) => ({ id, archived_at: notArchived })));
    expect(await check(server.fetchImpl)).toEqual({ ok: true, expected: servedIds.length, registered: servedIds.length, missing: [], extra: [] });
    expect(server.calls).toEqual([{ url: "http://inngest:8288/v1/apps/uncoil/functions", auth: `Bearer ${hashSigningKey(SIGNING_KEY)}` }]);
  });

  it("names a served job the server never registered", async () => {
    const server = inngestServer(servedIds.filter((id) => id !== "uncoil-crash-digest").map((id) => ({ id })));
    expect(await check(server.fetchImpl)).toMatchObject({ ok: false, registered: servedIds.length - 1, missing: ["uncoil-crash-digest"], extra: [] });
  });

  it("names a registered job this build no longer serves, ignoring archived ones", async () => {
    const server = inngestServer([
      ...servedIds.map((id) => ({ id })),
      { id: "uncoil-onboarding-reminder", archived_at: notArchived },
      { id: "uncoil-old-job", archived_at: "2026-12-14T20:00:00Z" },
    ]);
    expect(await check(server.fetchImpl)).toMatchObject({ ok: false, missing: [], extra: ["uncoil-onboarding-reminder"] });
  });

  it("is not ok when the server refuses, is unreachable or is not configured", async () => {
    expect(await check(inngestServer({ error: "Authentication failed" }, 401).fetchImpl)).toEqual({ ok: false, error: "inngest answered 401" });
    expect(await check((async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch)).toEqual({ ok: false, error: "inngest unreachable" });
    expect(await checkInngestRegistration({ baseUrl: "", signingKey: "" })).toEqual({ ok: false, error: "not configured" });
  });
});

describe("registeredIdsFor", () => {
  it("expects the extra failure function a job with onFailure registers", () => {
    const plain = inngest.createFunction({ id: "plain", triggers: [{ event: "test/plain" }] }, async () => null);
    const guarded = inngest.createFunction(
      { id: "guarded", triggers: [{ event: "test/guarded" }], onFailure: async () => null },
      async () => null,
    );
    expect(registeredIdsFor([plain, guarded])).toEqual(["uncoil-plain", "uncoil-guarded", "uncoil-guarded-failure"]);
  });
});

describe("hashSigningKey", () => {
  it("hashes the key bytes and keeps the prefix, as the Inngest server expects", () => {
    const digest = createHash("sha256").update(Buffer.from("ab".repeat(16), "hex")).digest("hex");
    expect(hashSigningKey(SIGNING_KEY)).toBe(`signkey-prod-${digest}`);
  });
});
