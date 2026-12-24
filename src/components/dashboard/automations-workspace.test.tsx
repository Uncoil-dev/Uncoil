import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const rows = [
  { _id: "a1", name: "Page on-call", eventSource: "run.failed", actionType: "webhook", destination: "https://example.com/••••", active: true },
  { _id: "a2", name: "Post to ops", eventSource: "alert.created", actionType: "slack", destination: "https://hooks.slack.com/services/••••", active: false },
];

// Every query answers with the rows, so they also say this person may change rules.
vi.mock("convex/react", () => ({ useQuery: () => Object.assign(rows, { canChange: true }), useMutation: () => async () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const { AutomationsWorkspace, draftToSave, keptAddress } = await import("./automations-workspace");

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

describe("saving an edited rule", () => {
  const saved = { ...rows[0], lastStatus: "ok", fireCount: 3, _creationTime: 1 };
  it("sends only the form's fields, and an empty address stands for the saved one", () => {
    const fields = { name: "Page on-call", eventSource: "run.failed", actionType: "webhook" };
    for (const typed of ["", "  "]) expect(draftToSave({ ...saved, destination: typed }, keptAddress(saved, "webhook"))).toEqual({ ...fields, destination: "https://example.com/••••" });
    expect(draftToSave({ ...saved, destination: "https://new.example.com/x" }, keptAddress(saved, "webhook"))).toEqual({ ...fields, destination: "https://new.example.com/x" });
  });

  it("asks for a new address when the action changes", () => {
    expect(keptAddress(saved, "slack")).toBe("");
    expect(keptAddress({ ...saved, actionType: "github_dispatch", destination: "acme/api" }, "github_dispatch")).toBe("");
  });
});
