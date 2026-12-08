import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loaded = vi.hoisted(() => ({ ran: false }));

const project = {
  name: "Support agent",
  planTier: "pro",
  runtimePolicy: {
    enforcementMode: "enforce",
    fallbackChain: ["gpt-4o", "claude-sonnet"],
    maxCostPerUserPerDay: 2.5,
  },
};

vi.mock("convex/react", () => ({
  useQuery: () => project,
  useMutation: () => vi.fn(),
}));

// Server rendering skips effects; run the policy-loading effect once so the saved fallback chain renders.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useEffect: (effect: () => void, deps?: unknown[]) => {
      if (deps && deps.length > 0 && !loaded.ran) {
        loaded.ran = true;
        effect();
      }
    },
  };
});

import { ProjectOrchestration, validatePolicy } from "./project-orchestration";

describe("ProjectOrchestration form", () => {
  beforeEach(() => {
    loaded.ran = false;
  });

  it("gives every text and number input an accessible name", () => {
    const html = renderToStaticMarkup(<ProjectOrchestration projectId="p1" />);
    const inputs = [...html.matchAll(/<input\b[^>]*>/g)].map((m) => m[0]);
    expect(inputs.length).toBeGreaterThanOrEqual(7);
    for (const input of inputs) {
      const id = input.match(/\bid="([^"]+)"/)?.[1];
      const labelled = input.includes("aria-label=") || (id && html.includes(`for="${id}"`));
      expect(labelled, input).toBeTruthy();
    }
  });

  it("names the icon-only and move buttons in the fallback chain", () => {
    const html = renderToStaticMarkup(<ProjectOrchestration projectId="p1" />);
    expect(html).toContain('aria-label="Move gpt-4o up"');
    expect(html).toContain('aria-label="Move claude-sonnet down"');
    expect(html).toContain('aria-label="Remove gpt-4o from the fallback chain"');
  });

  it("loads the saved per-user daily cap into its field", () => {
    const html = renderToStaticMarkup(<ProjectOrchestration projectId="p1" />);
    const input = html.match(/<input\b[^>]*id="policy-max-cost-user-day"[^>]*>/)?.[0];
    expect(input).toContain('value="2.5"');
    expect(html).toContain("Needs endUserId set in the SDK.");
  });
});

describe("validatePolicy", () => {
  const base = {
    enforcementMode: "enforce" as const,
    maxCostPerRun: "",
    maxCostPerDay: "",
    maxCostPerUserPerDay: "",
    fallbackChain: [],
    retryPolicy: { maxAttempts: 3, backoffMs: 1000, backoffMultiplier: 2, retryableErrors: ["timeout"] },
    latencyBudgetMs: "",
  };

  it("saves the per-user daily cap as a number and leaves it unset when empty", () => {
    const set = validatePolicy({ ...base, maxCostPerUserPerDay: "1.25" });
    expect(set.ok && set.value.maxCostPerUserPerDay).toBe(1.25);
    const empty = validatePolicy(base);
    expect(empty.ok && empty.value.maxCostPerUserPerDay).toBeUndefined();
  });

  it("rejects a per-user daily cap that is not positive", () => {
    expect(validatePolicy({ ...base, maxCostPerUserPerDay: "-1" })).toEqual({
      ok: false,
      error: "Max cost per user per day must be a positive number",
    });
  });
});
