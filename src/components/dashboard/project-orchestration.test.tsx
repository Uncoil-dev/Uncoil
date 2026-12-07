import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loaded = vi.hoisted(() => ({ ran: false }));

const project = {
  name: "Support agent",
  planTier: "pro",
  runtimePolicy: { enforcementMode: "enforce", fallbackChain: ["gpt-4o", "claude-sonnet"] },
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

import { ProjectOrchestration } from "./project-orchestration";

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
});
