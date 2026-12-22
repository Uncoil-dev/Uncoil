import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const rows = [
  { _id: "a1", name: "Page on-call", eventSource: "run.failed", actionType: "webhook", destination: "https://example.com/hook", active: true },
  { _id: "a2", name: "Post to ops", eventSource: "alert.created", actionType: "slack", destination: "https://hooks.slack.com/services/x", active: false },
];

// Every query answers with the rows, so they also say this person may change rules.
vi.mock("convex/react", () => ({ useQuery: () => Object.assign(rows, { canChange: true }), useMutation: () => async () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const { AutomationsWorkspace } = await import("./automations-workspace");

describe("automation rule controls", () => {
  it("names each rule's switch and buttons so rows can be told apart", () => {
    const html = renderToStaticMarkup(<AutomationsWorkspace projectId="p1" />);
    for (const name of ["Page on-call", "Post to ops"]) {
      expect(html).toContain(`aria-label="Run rule ${name}"`);
      expect(html).toContain(`aria-label="Edit ${name}"`);
      expect(html).toContain(`aria-label="Delete ${name}"`);
    }
    expect(html).not.toContain('aria-label="Pause"');
    expect(html).not.toContain('aria-label="Turn on"');
  });
});
