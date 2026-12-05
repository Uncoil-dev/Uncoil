import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("convex/react", () => ({
  useQuery: () => ({ name: "Support agent", planTier: "pro" }),
  useMutation: () => vi.fn(),
}));

import { ProjectOrchestration } from "./project-orchestration";

describe("ProjectOrchestration form", () => {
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
});
