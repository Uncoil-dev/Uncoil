import { describe, it, expect, vi } from "vitest";
import {
  UncoilClient,
  CostCeilingError,
  RuntimePolicy,
  UNCOIL_REGION_HOSTS,
  span,
  traceAgent,
} from "../src/index";

// ─── Helpers ──────────────────────────────────────────────────────
function makePolicy(overrides: Partial<RuntimePolicy> = {}): RuntimePolicy {
  return {
    enforcementMode: "observe",
    fallbackChain: ["gpt-4o", "claude-sonnet-4-20250514"],
    retryPolicy: {
      maxAttempts: 1,
      backoffMs: 0,
      backoffMultiplier: 2,
      retryableErrors: ["rate_limit", "timeout", "5xx"],
    },
    ...overrides,
  };
}

function makeClient(config: ConstructorParameters<typeof UncoilClient>[0] = {}): UncoilClient {
  const client = new UncoilClient({
    apiKey: "test-key",
    host: "http://localhost:9999",
    ...config,
  });
  vi.spyOn(client, "ingest").mockResolvedValue(undefined);
  return client;
}

describe("regional cloud configuration", () => {
  it("selects the requested regional host", () => {
    const client = new UncoilClient({ apiKey: "test-key", region: "us" });
    expect((client as any).host).toBe(UNCOIL_REGION_HOSTS.us);
  });

  it("rejects a regional key configured for the wrong cloud", () => {
    const seen: string[] = [];
    new UncoilClient({ apiKey: "uncoil_sk_live_eu_example", region: "us", onError: (error) => seen.push(error.message) });
    expect(seen).toEqual([expect.stringContaining("belongs to EU")]);
  });

  it("assigns pre-region keys to the EU cloud", () => {
    const seen: string[] = [];
    new UncoilClient({ apiKey: "uncoil_sk_live_legacy", region: "us", onError: (error) => seen.push(error.message) });
    expect(seen).toEqual([expect.stringContaining("belongs to EU")]);
  });
});

function mockFetchForCostCheck(...responses: Array<{ ok: boolean; status?: number; body?: any }>) {
  let callIdx = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = vi.fn().mockImplementation(() => {
    const resp = responses[Math.min(callIdx++, responses.length - 1)];
    return Promise.resolve({
      ok: resp.ok,
      status: resp.status ?? 200,
      json: () => Promise.resolve(resp.body ?? {}),
    });
  }) as any;
  return () => { globalThis.fetch = originalFetch; };
}

// ─── RuntimePolicy type tests ─────────────────────────────────────
describe("RuntimePolicy type structure", () => {
  it("has required fields", () => {
    const policy: RuntimePolicy = makePolicy();
    expect(policy.enforcementMode).toBe("observe");
    expect(Array.isArray(policy.fallbackChain)).toBe(true);
    expect(policy.retryPolicy).toBeDefined();
    expect(typeof policy.retryPolicy.maxAttempts).toBe("number");
    expect(typeof policy.retryPolicy.backoffMs).toBe("number");
    expect(typeof policy.retryPolicy.backoffMultiplier).toBe("number");
    expect(Array.isArray(policy.retryPolicy.retryableErrors)).toBe(true);
  });

  it("optional cost ceiling fields are undefined by default", () => {
    const policy: RuntimePolicy = makePolicy();
    expect(policy.maxCostPerRun).toBeUndefined();
    expect(policy.maxCostPerDay).toBeUndefined();
    expect(policy.latencyBudgetMs).toBeUndefined();
  });

  it("can set cost ceilings", () => {
    const policy: RuntimePolicy = makePolicy({
      maxCostPerRun: 0.1,
      maxCostPerDay: 5.0,
    });
    expect(policy.maxCostPerRun).toBe(0.1);
    expect(policy.maxCostPerDay).toBe(5.0);
  });

  it("can set latency budget", () => {
    const policy: RuntimePolicy = makePolicy({ latencyBudgetMs: 10000 });
    expect(policy.latencyBudgetMs).toBe(10000);
  });
});

// ─── UncoilClient construction ─────────────────────────────────
describe("UncoilClient", () => {
  it("constructs with API key", () => {
    const client = makeClient();
    expect(client).toBeInstanceOf(UncoilClient);
  });

  it("constructs with env fallback", () => {
    process.env.UNCOIL_API_KEY = "env-key";
    const client = new UncoilClient({ host: "http://localhost:9999" });
    expect(client).toBeInstanceOf(UncoilClient);
    delete process.env.UNCOIL_API_KEY;
  });

  it("copies release context onto ingested observations", async () => {
    const client = new UncoilClient({
      apiKey: "test-key",
      host: "http://localhost:9999",
      release: "release-42",
      environment: "production",
      sessionId: "session-1",
      tags: ["checkout"],
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true } as Response);
    await client.ingest({ spanType: "llm_call", input: "hello" });
    const body = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(body.release).toBe("release-42");
    expect(body.environment).toBe("production");
    expect(body.sessionId).toBe("session-1");
    expect(body.tags).toEqual(["checkout"]);
    fetchSpy.mockRestore();
  });

  it("merges client default metadata under span metadata", async () => {
    const client = new UncoilClient({
      apiKey: "test-key",
      host: "http://localhost:9999",
      metadata: { service: "checkout", customer_tier: "pro" },
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true } as Response);
    await client.ingest({ runId: "r1", spanType: "llm_call", input: "hello", metadata: { customer_tier: "free", step: 1 } });
    await client.ingest({ runId: "r1", spanType: "llm_call", input: "hello" });
    const first = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    const second = JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body));
    expect(first.metadata).toEqual({ service: "checkout", customer_tier: "free", step: 1 });
    expect(second.metadata).toEqual({ service: "checkout", customer_tier: "pro" });
    fetchSpy.mockRestore();
  });

  it("keeps a deploymentId set on the span over the client default", async () => {
    const client = new UncoilClient({ apiKey: "test-key", host: "http://localhost:9999", deploymentId: "client-default" });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true } as Response);
    await client.ingest({ spanType: "llm_call", input: "hello", deploymentId: "d1" });
    const body = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(body.deploymentId).toBe("d1");
    fetchSpy.mockRestore();
  });
});

// ─── orchestrate — success on primary model ───────────────────────
describe("orchestrate: success on primary model", () => {
  it("calls the primary model and returns result", async () => {
    const client = makeClient();
    const callFn = vi.fn().mockResolvedValue("primary-result");

    const result = await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy(),
      call: callFn,
    });

    expect(result).toBe("primary-result");
    expect(callFn).toHaveBeenCalledOnce();
    expect(callFn).toHaveBeenCalledWith("gpt-4o", expect.any(AbortSignal));
  });

  it("ingests span with correct metadata", async () => {
    const client = makeClient();
    const ingestSpy = vi.spyOn(client, "ingest");

    await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy(),
      call: vi.fn().mockResolvedValue("ok"),
      input: "test input",
      runId: "run-123",
    });

    expect(ingestSpy).toHaveBeenCalledOnce();
    const span = ingestSpy.mock.calls[0][0];
    expect(span.spanType).toBe("llm_call");
    expect(span.modelId).toBe("gpt-4o");
    expect(span.runId).toBe("run-123");
    expect(span.metadata!.orchestrationAttempt).toBe(1);
    expect(span.metadata!.orchestrationIsFallback).toBe(false);
    expect(span.metadata!.orchestrationFinal).toBe(true);
    expect(span.metadata!.orchestrationFailOpen).toBe(false);
  });
});

// ─── orchestrate — fallback on error ──────────────────────────────
describe("orchestrate: fallback on error", () => {
  it("falls back to second model when primary throws retryable error", async () => {
    const client = makeClient();
    const callFn = vi.fn()
      .mockRejectedValueOnce(new Error("rate limit exceeded"))
      .mockRejectedValueOnce(new Error("rate limit exceeded"))
      .mockResolvedValueOnce("fallback-result");

    const result = await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({ enforcementMode: "enforce" }),
      call: callFn,
    });

    expect(result).toBe("fallback-result");
    expect(callFn).toHaveBeenCalledTimes(3);
    expect(callFn.mock.calls[0][0]).toBe("gpt-4o");
    expect(callFn.mock.calls[1][0]).toBe("gpt-4o");
    expect(callFn.mock.calls[2][0]).toBe("claude-sonnet-4-20250514");
  });

  it("does NOT retry on non-retryable errors", async () => {
    const client = makeClient();
    const callFn = vi.fn()
      .mockRejectedValueOnce(new Error("invalid_api_key"))
      .mockResolvedValueOnce("fallback-result");

    const result = await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({ enforcementMode: "enforce" }),
      call: callFn,
    });

    expect(result).toBe("fallback-result");
    expect(callFn).toHaveBeenCalledTimes(2);
  });

  it("falls back to next model on AbortError (latency abort)", async () => {
    const client = makeClient();
    const ingestSpy = vi.spyOn(client, "ingest");
    const abortError = new DOMException("The operation was aborted", "AbortError");
    const callFn = vi.fn()
      .mockRejectedValueOnce(abortError)
      .mockResolvedValueOnce("fallback-result");

    const result = await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({
        enforcementMode: "enforce",
        latencyBudgetMs: 1,
      }),
      call: callFn,
    });

    expect(result).toBe("fallback-result");

    const errorSpan = ingestSpy.mock.calls[0]?.[0];
    expect(errorSpan?.metadata?.orchestrationFallbackReason).toBeNull();

    const fallbackSpan = ingestSpy.mock.calls.find(
      (c: any) => c[0].metadata?.orchestrationIsFallback === true
    );
    expect(fallbackSpan?.[0]?.metadata?.orchestrationFallbackReason).toBe("latency_budget");
  });

  it("ingests fallback reason as provider_error for non-latency errors", async () => {
    const client = makeClient();
    const ingestSpy = vi.spyOn(client, "ingest");

    await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({ enforcementMode: "enforce" }),
      call: vi.fn()
        .mockRejectedValueOnce(new Error("5xx server error"))
        .mockResolvedValueOnce("ok"),
    });

    const fallbackSpan = ingestSpy.mock.calls.find(
      (c: any) => c[0].metadata?.orchestrationIsFallback === true
    );
    expect(fallbackSpan?.[0]?.metadata?.orchestrationFallbackReason).toBe("provider_error");
  });
});

// ─── orchestrate — terminal failure ───────────────────────────────
describe("orchestrate: terminal failure", () => {
  it("throws the last Error when all fallback models exhausted", async () => {
    const client = makeClient();
    const callFn = vi.fn().mockRejectedValue(new Error("fail"));

    await expect(
      client.orchestrate({
        model: "gpt-4o",
        policy: makePolicy({ enforcementMode: "enforce" }),
        call: callFn,
      })
    ).rejects.toThrow("fail");

    expect(callFn).toHaveBeenCalledTimes(2);
  });

  it("throws a typed error with a hint when a non-Error was thrown", async () => {
    const client = makeClient();
    const callFn = vi.fn().mockRejectedValue("string error");

    await expect(
      client.orchestrate({
        model: "gpt-4o",
        policy: makePolicy({ enforcementMode: "enforce" }),
        call: callFn,
      })
    ).rejects.toMatchObject({
      name: "UncoilError",
      code: "fallbacks_exhausted",
      hint: expect.stringContaining("retry policy"),
    });
  });
});

// ─── orchestrate — retry with backoff ─────────────────────────────
describe("orchestrate: retry with backoff", () => {
  it("retries up to maxAttempts on primary model before falling back", async () => {
    const client = makeClient();
    const callFn = vi.fn()
      .mockRejectedValueOnce(new Error("rate limit exceeded"))
      .mockRejectedValueOnce(new Error("rate limit exceeded"))
      .mockResolvedValueOnce("ok-after-retry");

    const result = await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({
        enforcementMode: "enforce",
        retryPolicy: {
          maxAttempts: 3,
          backoffMs: 0,
          backoffMultiplier: 2,
          retryableErrors: ["rate_limit"],
        },
      }),
      call: callFn,
    });

    expect(result).toBe("ok-after-retry");
    expect(callFn).toHaveBeenCalledTimes(3);
  });

  it("does not retry on AbortError", async () => {
    const client = makeClient();
    const abortError = new DOMException("aborted", "AbortError");
    const callFn = vi.fn()
      .mockRejectedValue(abortError);

    await expect(
      client.orchestrate({
        model: "gpt-4o",
        policy: makePolicy({
          enforcementMode: "enforce",
          latencyBudgetMs: 1,
          retryPolicy: {
            maxAttempts: 3,
            backoffMs: 0,
            backoffMultiplier: 2,
            retryableErrors: ["timeout"],
          },
        }),
        call: callFn,
      })
    ).rejects.toThrow();

    expect(callFn).toHaveBeenCalledTimes(2);
  });
});

// ─── orchestrate — cost ceiling ───────────────────────────────────
describe("orchestrate: cost ceiling enforcement", () => {
  it("blocks when server says maxCostPerRun exceeded", async () => {
    const client = makeClient();
    const restore = mockFetchForCostCheck(
      { ok: true, body: { allowed: false, reason: "maxCostPerRun", currentCost: 0.15, ceiling: 0.1 } }
    );

    await expect(
      client.orchestrate({
        model: "gpt-4o",
        policy: makePolicy({
          enforcementMode: "enforce",
          maxCostPerRun: 0.1,
        }),
        call: vi.fn(),
      })
    ).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof CostCeilingError && e.daily === false && e.currentCost === 0.15 && e.ceiling === 0.1
    );
    await expect(
      client.orchestrate({
        model: "gpt-4o",
        policy: makePolicy({ enforcementMode: "enforce", maxCostPerRun: 0.1 }),
        call: vi.fn(),
      })
    ).rejects.toThrow("Cost ceiling reached");

    restore();
  });

  it("blocks when server says maxCostPerDay exceeded", async () => {
    const client = makeClient();
    const restore = mockFetchForCostCheck(
      { ok: true, body: { allowed: false, reason: "maxCostPerDay", currentCost: 6.0, ceiling: 5.0 } }
    );

    await expect(
      client.orchestrate({
        model: "gpt-4o",
        policy: makePolicy({
          enforcementMode: "enforce",
          maxCostPerDay: 5.0,
        }),
        call: vi.fn(),
      })
    ).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof CostCeilingError && e.daily === true && e.currentCost === 6 && e.ceiling === 5
    );
    await expect(
      client.orchestrate({
        model: "gpt-4o",
        policy: makePolicy({ enforcementMode: "enforce", maxCostPerDay: 5 }),
        call: vi.fn(),
      })
    ).rejects.toThrow("Daily cost ceiling reached");

    restore();
  });

  it("stops one end user at the per-user daily cap while another user passes", async () => {
    const bodies: Array<{ endUserId?: string }> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      const refused = body.endUserId === "user-a";
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(refused
          ? { allowed: false, reason: "maxCostPerUserPerDay", currentCost: 2, ceiling: 1 }
          : { allowed: true }),
      });
    }) as typeof fetch;
    const client = new UncoilClient({ apiKey: "test-key", host: "http://localhost:9999", endUserId: "user-b" });
    const ingestSpy = vi.spyOn(client, "ingest").mockResolvedValue(undefined);
    const policy = makePolicy({ enforcementMode: "enforce", maxCostPerUserPerDay: 1, fallbackChain: [] });

    try {
      const call = vi.fn().mockResolvedValue("ok");
      await expect(client.orchestrate({ model: "gpt-4o", policy, call, endUserId: "user-a" })).rejects.toSatisfy(
        (e: unknown) => e instanceof CostCeilingError && e.reason === "user_cap" && e.daily === true && e.ceiling === 1
      );
      expect(call).not.toHaveBeenCalled();
      const blocked = ingestSpy.mock.calls.find((c) => c[0].metadata?.orchestrationBlocked === true);
      expect(blocked![0].metadata!.orchestrationReason).toBe("user_cap");

      await expect(client.orchestrate({ model: "gpt-4o", policy, call })).resolves.toBe("ok");
      expect(bodies.map((b) => b.endUserId)).toEqual(["user-a", "user-b"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

    /** Adds to the user, run and day counters in that order and stops at the first one that would pass its cap. */
    const olderServer = (caps: Record<string, number>) => {
      const spent: Record<string, number> = {};
      const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
        if (!String(url).endsWith("/check-cost")) return new Response("{}", { status: 200 });
        const body = JSON.parse(String(init?.body)) as { incrementUsd: number; runId: string; endUserId?: string };
        for (const [reason, key] of [["maxCostPerUserPerDay", body.endUserId], ["maxCostPerRun", body.runId], ["maxCostPerDay", "day"]] as const) {
          if (!key || caps[reason] === undefined) continue;
          const total = (spent[key] ?? 0) + body.incrementUsd;
          if (total > caps[reason]) return Response.json({ allowed: false, reason, currentCost: spent[key] ?? 0, ceiling: caps[reason] });
          spent[key] = total;
        }
        return Response.json({ allowed: true });
      });
      return { spent, spy };
    };
    const newClientCall = (costUsd: number, runId: string, endUserId?: string) => new UncoilClient({ apiKey: "k" }).orchestrate({
      policy: { enforcementMode: "enforce", maxCostPerRun: 0.05, fallbackChain: [], retryPolicy: { maxAttempts: 1, backoffMs: 1, backoffMultiplier: 1, retryableErrors: [] } },
      call: async () => "ok", model: "gpt-4o", calculateCost: () => costUsd, runId, endUserId,
    });

    it("holds a shared day cap on an older server when calls take most of the run cap", async () => {
      const { spy } = olderServer({ maxCostPerRun: 0.05, maxCostPerDay: 0.1 });
      try {
        for (let i = 0; i < 3; i++) await newClientCall(0.04, `r${i}`);
        await expect(newClientCall(0.04, "r3")).rejects.toThrow(CostCeilingError);
      } finally { spy.mockRestore(); }
    });

    it("does not charge the user again when it fills a run cap on an older server", async () => {
      const { spent, spy } = olderServer({ maxCostPerUserPerDay: 1, maxCostPerRun: 0.05 });
      try {
        for (const cost of [0.02, 0.04]) await newClientCall(cost, "r1", "alice");
        expect(spent.alice).toBeCloseTo(0.06, 6);
        expect(spent.r1).toBeCloseTo(0.05, 6);
      } finally { spy.mockRestore(); }
    });

    it("holds a shared cap on an older server that adds every amount it allows", async () => {
      let spent = 0;
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
        if (!String(url).endsWith("/check-cost")) return new Response("{}", { status: 200 });
        const total = spent + (JSON.parse(String(init?.body)) as { incrementUsd: number }).incrementUsd;
        if (total > 0.05) return Response.json({ allowed: false, reason: "maxCostPerRun", currentCost: spent, ceiling: 0.05 });
        spent = total;
        return Response.json({ allowed: true });
      });
      // Each call from a new client, like separate servers.
      const oneCall = () => new UncoilClient({ apiKey: "k" }).orchestrate({
        policy: { enforcementMode: "enforce", maxCostPerRun: 0.05, fallbackChain: [], retryPolicy: { maxAttempts: 1, backoffMs: 1, backoffMultiplier: 1, retryableErrors: [] } },
        call: async () => "ok", model: "gpt-4o", calculateCost: () => 0.02, runId: "r1",
      });
      try {
        for (let i = 0; i < 3; i++) await oneCall();
        await expect(oneCall()).rejects.toThrow(CostCeilingError);
      } finally { fetchSpy.mockRestore(); }
    });

  it("checks without adding an estimate, then records the real cost for the same user", async () => {
    const client = makeClient();
    const restore = mockFetchForCostCheck({ ok: true, body: { allowed: true } });
    try {
      await client.orchestrate({
        model: "gpt-4o",
        policy: makePolicy({ enforcementMode: "enforce", maxCostPerRun: 1, maxCostPerDay: 1, maxCostPerUserPerDay: 1 }),
        call: vi.fn().mockResolvedValue("ok"),
        calculateCost: () => 0.002,
        runId: "r1",
        endUserId: "alice",
      });
      const bodies = vi.mocked(globalThis.fetch).mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
      expect(bodies).toEqual([
        { phase: "check", runId: "r1", incrementUsd: 1e-9, endUserId: "alice", maxCostPerRun: 1, maxCostPerDay: 1, maxCostPerUserPerDay: 1 },
        { phase: "record", runId: "r1", incrementUsd: 0.002, endUserId: "alice" },
      ]);
    } finally {
      restore();
    }
  });

  describe("when Uncoil cannot answer", () => {
    const policy = makePolicy({ enforcementMode: "enforce", maxCostPerRun: 1 });
    const callUntilStopped = async (client: UncoilClient) => {
      const call = vi.fn().mockResolvedValue("ok");
      for (let i = 0; i < 10; i++) {
        try { await client.orchestrate({ model: "m", policy, call, calculateCost: () => 0.4, runId: "r1" }); } catch (error) {
          expect(error).toMatchObject({ code: "cost_ceiling_exceeded", ceiling: 1 });
          break;
        }
      }
      return call.mock.calls.length;
    };

    it.each([
      ["is down", () => Promise.reject(new Error("offline"))],
      ["answers 500", () => Promise.resolve(new Response("", { status: 500 }))],
      ["is an older server that never refuses", () => Promise.resolve(Response.json({ allowed: true }))],
    ])("still stops at the cap in code when the server %s", async (_name, answer) => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(answer);
      try { expect(await callUntilStopped(makeClient())).toBe(3); } finally { fetchSpy.mockRestore(); }
    });

    it("gives up on a check that hangs, tells the app once and makes the call", async () => {
      const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort(new Error("timed out")));
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => new Promise((_resolve, reject) => {
        if (init?.signal?.aborted) reject(init.signal.reason);
      }));
      const onError = vi.fn();
      try {
        const client = makeClient({ onError });
        for (let i = 0; i < 2; i++) await expect(client.orchestrate({ model: "m", policy, call: async () => "ok", calculateCost: () => 0.1, runId: "r1" })).resolves.toBe("ok");
        expect(onError.mock.calls.filter(([error]) => error.code === "cost_check_failed")).toHaveLength(1);
      } finally { fetchSpy.mockRestore(); timeout.mockRestore(); }
    });
  });

  it("warns about a lost cost even when an earlier check already failed", async () => {
    const onError = vi.fn();
    const restore = mockFetchForCostCheck({ ok: false, status: 500 }, { ok: true, body: { allowed: true } }, { ok: true, body: { allowed: true } }, { ok: false, status: 500 });
    try {
      const client = makeClient({ onError });
      const policy = makePolicy({ enforcementMode: "enforce", maxCostPerRun: 1 });
      for (let i = 0; i < 2; i++) await client.orchestrate({ model: "m", policy, call: async () => "ok", calculateCost: () => 0.1, runId: "r1" });
      expect(onError.mock.calls.map(([error]) => error.code).filter((code) => code.startsWith("cost_"))).toEqual(["cost_check_failed", "cost_record_failed"]);
    } finally { restore(); }
  });

  it("says so when a cap has no calculateCost to count with", async () => {
    const onError = vi.fn();
    const restore = mockFetchForCostCheck({ ok: true, body: { allowed: true } });
    try {
      await makeClient({ onError }).orchestrate({ model: "m", policy: makePolicy({ enforcementMode: "enforce", maxCostPerRun: 1 }), call: async () => "ok" });
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "no_cost_function" }));
    } finally { restore(); }
  });

  it("records cost ceiling block in span metadata", async () => {
    const client = makeClient();
    const ingestSpy = vi.spyOn(client, "ingest");
    const restore = mockFetchForCostCheck(
      { ok: true, body: { allowed: false, reason: "maxCostPerRun", currentCost: 0.15, ceiling: 0.1 } }
    );

    await expect(
      client.orchestrate({
        model: "gpt-4o",
        policy: makePolicy({
          enforcementMode: "enforce",
          maxCostPerRun: 0.1,
        }),
        call: vi.fn(),
      })
    ).rejects.toThrow();

    const blockedSpan = ingestSpy.mock.calls.find(
      (c: any) => c[0].metadata?.orchestrationBlocked === true
    );
    expect(blockedSpan).toBeDefined();
    expect(blockedSpan![0].metadata!.orchestrationReason).toBe("cost_ceiling");

    restore();
  });
});

// ─── orchestrate — fail-open monitoring ───────────────────────────
describe("orchestrate: fail-open monitoring", () => {
  it("sets _lastFailOpen when check-cost endpoint fails", async () => {
    const client = makeClient();
    const restore = mockFetchForCostCheck(
      { ok: false, status: 500 }
    );

    await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({
        enforcementMode: "enforce",
        maxCostPerRun: 0.1,
      }),
      call: vi.fn().mockResolvedValue("ok"),
    });

    expect((client as any)._lastFailOpen).toBe(true);

    restore();
  });

  it("resets _lastFailOpen when check-cost succeeds after a failure", async () => {
    const client = makeClient();
    const restore = mockFetchForCostCheck(
      { ok: false, status: 500 },
      { ok: true, body: { allowed: true } },
    );

    // First call: the single check covering both ceilings fails
    await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({
        enforcementMode: "enforce",
        maxCostPerRun: 0.1,
        maxCostPerDay: 0.1,
      }),
      call: vi.fn().mockResolvedValue("ok"),
    });

    expect((client as any)._lastFailOpen).toBe(true);

    // Second call: the check succeeds (resets the flag)
    await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({
        enforcementMode: "enforce",
        maxCostPerRun: 0.1,
        maxCostPerDay: 0.1,
      }),
      call: vi.fn().mockResolvedValue("ok"),
    });

    expect((client as any)._lastFailOpen).toBe(false);

    restore();
  });

  it("includes fail-open flag in span metadata", async () => {
    const client = makeClient();
    const ingestSpy = vi.spyOn(client, "ingest");
    const restore = mockFetchForCostCheck(
      { ok: false, status: 500 }
    );

    await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({
        enforcementMode: "enforce",
        maxCostPerRun: 0.1,
      }),
      call: vi.fn().mockResolvedValue("ok"),
    });

    const finalSpan = ingestSpy.mock.calls.find(
      (c: any) => c[0].metadata?.orchestrationFinal === true
    );
    expect(finalSpan![0].metadata!.orchestrationFailOpen).toBe(true);

    restore();
  });
});

// ─── orchestrate — observe mode skips enforcement ─────────────────
describe("orchestrate: observe mode", () => {
  it("skips cost ceiling checks in observe mode", async () => {
    const client = makeClient();
    const callFn = vi.fn().mockResolvedValue("ok");
    const restore = mockFetchForCostCheck(
      { ok: true, body: { allowed: false, reason: "maxCostPerRun" } }
    );

    const result = await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({
        enforcementMode: "observe",
        maxCostPerRun: 0.1,
      }),
      call: callFn,
    });

    expect(result).toBe("ok");

    // fetch was NOT called for cost check — ingest fire-and-forget uses fetch too
    // so check that the call was NOT to the check-cost endpoint
    const fetchCalls = (globalThis.fetch as any).mock?.calls ?? [];
    const costCheckCalls = fetchCalls.filter((c: any[]) =>
      typeof c[0] === "string" && c[0].includes("check-cost")
    );
    expect(costCheckCalls).toHaveLength(0);

    restore();
  });

  it("skips latency abort in observe mode", async () => {
    const client = makeClient();
    const callFn = vi.fn().mockResolvedValue("ok");

    const result = await client.orchestrate({
      model: "gpt-4o",
      policy: makePolicy({
        enforcementMode: "observe",
        latencyBudgetMs: 1,
      }),
      call: callFn,
    });

    expect(result).toBe("ok");
  });
});

describe("CostCeilingError", () => {
  it("carries a stable code and never prints undefined when the amounts are unknown", () => {
    const known = new CostCeilingError(true, 6, 5);
    expect(known.code).toBe("cost_ceiling_exceeded");
    expect(known.message).toBe("Daily cost ceiling reached: $6.0000 >= $5");
    expect(new CostCeilingError(false).message).toBe("Cost ceiling reached.");
  });
});

describe("orchestrate without an API key", () => {
  it("returns the call result and makes no cost-check request", async () => {
    delete process.env.UNCOIL_API_KEY;
    delete process.env.TRACIFY_API_KEY;
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const client = new UncoilClient({ host: "http://localhost:9999", onError: () => {} });
      const result = await client.orchestrate({
        policy: makePolicy({ enforcementMode: "enforce", maxCostPerRun: 1, maxCostPerDay: 5 }),
        model: "gpt-4o",
        input: "hi",
        call: async () => "ok",
      });
      expect(result).toBe("ok");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// ─── orchestrate — how the run ends ───────────────────────────────
describe("orchestrate: how the run ends", () => {
  const ending = (type?: string) => type === "run_end" || type === "error";

  /** Runs `body` with a real client and returns every span it sent. */
  async function sent(body: (client: UncoilClient) => Promise<unknown>, config: ConstructorParameters<typeof UncoilClient>[0] = {}, caps: any[] = []) {
    const spans: any[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any, init: any) => {
      if (String(url).endsWith("/check-cost")) return new Response(JSON.stringify(caps.shift() ?? { allowed: true }));
      spans.push(JSON.parse(init.body));
      return new Response("{}", { status: 202 });
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await body(new UncoilClient({ apiKey: "test-key", host: "http://localhost:9999", ...config })).catch(() => {});
    } finally {
      fetchSpy.mockRestore();
      vi.restoreAllMocks();
    }
    return spans;
  }
  const failing = (...models: string[]) => vi.fn(async (model: string) => {
    if (models.includes(model)) throw new Error(`${model} overloaded`);
    return `${model} answered`;
  });
  const both = ["gpt-4o", "claude-sonnet-4-20250514"];

  it("completes a run of its own when the fallback answers, and still shows the failed try", async () => {
    const spans = await sent((client) => client.orchestrate({ model: "gpt-4o", policy: makePolicy(), call: failing("gpt-4o"), calculateCost: () => 0.02 }));
    expect(spans.map((s) => s.spanType)).toEqual(["llm_call", "llm_call", "run_end"]);
    expect(new Set(spans.map((s) => s.runId)).size).toBe(1);
    expect(spans[0]).toMatchObject({ modelId: "gpt-4o", errorType: "Error", errorMessage: "gpt-4o overloaded", parentSpanId: spans[2].spanId });
    expect(spans[1]).toMatchObject({ modelId: "claude-sonnet-4-20250514", costUsd: 0.02, parentSpanId: spans[2].spanId });
    expect(spans[1].errorType).toBeUndefined();
    expect(spans[2].parentSpanId).toBeUndefined();
  });

  it("completes the run when a retry of the same model answers", async () => {
    const call = vi.fn().mockRejectedValueOnce(new Error("rate limit exceeded")).mockResolvedValue("ok");
    const spans = await sent((client) => client.orchestrate({ model: "gpt-4o", policy: makePolicy({ fallbackChain: [] }), call }));
    expect(spans.map((s) => [s.spanType, s.errorType])).toEqual([["llm_call", "Error"], ["llm_call", undefined], ["run_end", undefined]]);
  });

  it("fails the run once when every model fails", async () => {
    const spans = await sent((client) => client.orchestrate({ model: "gpt-4o", policy: makePolicy(), call: failing(...both) }));
    expect(spans.map((s) => s.spanType)).toEqual(["llm_call", "llm_call", "error"]);
    expect(spans[2]).toMatchObject({ errorMessage: "claude-sonnet-4-20250514 overloaded" });
  });

  it("leaves the end of an agent's run to the agent", async () => {
    const agent = (models: string[], caught: boolean) => sent((client) => traceAgent(async () => {
      try { return await client.orchestrate({ model: "gpt-4o", policy: makePolicy(), call: failing(...models) }); }
      catch (error) { if (!caught) throw error; return "sorry"; }
    }, { apiKey: "test-key", host: "http://localhost:9999" })());
    expect((await agent(["gpt-4o"], false)).map((s) => s.spanType).filter(ending)).toEqual(["run_end"]);
    expect((await agent(both, true)).map((s) => s.spanType).filter(ending)).toEqual(["run_end"]);
    expect((await agent(both, false)).map((s) => s.spanType).filter(ending)).toEqual(["error"]);
  });

  it("ends a run with a given id only when no model is left, since nothing else will", async () => {
    const run = (...models: string[]) => sent((client) => client.orchestrate({ model: "gpt-4o", policy: makePolicy(), call: failing(...models), runId: "mine" }));
    expect((await run("gpt-4o")).map((s) => s.spanType)).toEqual(["llm_call", "llm_call"]);
    expect((await run(...both)).map((s) => s.spanType)).toEqual(["llm_call", "error"]);
    // A step outside any run ends its own run.
    const inBareStep = await sent((client) => span("step", () => client.orchestrate({ model: "gpt-4o", policy: makePolicy(), call: failing(...both) }), { client }));
    expect(inBareStep.map((s) => s.spanType)).toEqual(["llm_call", "llm_call", "span", "error"]);
  });

  it("fails a run with a given id when the cost cap stops the fallback after a failure, not when it only caps", async () => {
    const policy = makePolicy({ enforcementMode: "enforce", maxCostPerRun: 0.1 });
    const blocked = { allowed: false, reason: "maxCostPerRun", currentCost: 0.2, ceiling: 0.1 };
    const run = (caps: any[]) => sent((client) => client.orchestrate({ model: "gpt-4o", policy, call: failing(...both), runId: "mine", calculateCost: () => 0 }), {}, caps);
    const failedThenCapped = await run([{ allowed: true }, blocked]);
    expect(failedThenCapped.map((s) => s.spanType)).toEqual(["llm_call", "error"]);
    expect(failedThenCapped[1]).toMatchObject({ errorType: "CostCeilingError", metadata: { orchestrationBlocked: true } });
    expect((await run([blocked, { ...blocked }])).map((s) => s.spanType)).toEqual(["llm_call", "llm_call"]);
  });

  it("stamps each try with its start, so a slow failed try does not seem to end after the answer", async () => {
    const call = vi.fn(async (model: string) => {
      await new Promise((resolve) => setTimeout(resolve, model === "gpt-4o" ? 80 : 5));
      if (model === "gpt-4o") throw new Error("down");
      return "ok";
    });
    const spans = await sent((client) => client.orchestrate({ model: "gpt-4o", policy: makePolicy(), call }));
    const ends = spans.map((s) => Date.parse(s.createdAt) + s.latencyMs);
    expect(ends[0]).toBeLessThanOrEqual(ends[1]);
    expect(ends[1]).toBeLessThanOrEqual(ends[2]);
  });

  it("does not send the failed try of a run that sampling drops, but does send a run that failed", async () => {
    const run = (...models: string[]) => sent((client) => client.orchestrate({ model: "gpt-4o", policy: makePolicy(), call: failing(...models) }), { sampleRate: 0 });
    expect(await run("gpt-4o")).toEqual([]);
    expect((await run(...both)).map((s) => s.spanType)).toEqual(["error"]);
  });
});
