import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("convex/react", () => ({
  useQuery: () => undefined,
  useMutation: () => async () => undefined,
}));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }) } }));

import { EvaluationEngineDashboard, errorMessage } from "./evaluation-engine-dashboard";

describe("errorMessage", () => {
  it("shows the error's own message when it has one", () => {
    expect(errorMessage(new Error("Monitor not found"), "Monitor could not be updated.")).toBe("Monitor not found");
  });

  it("falls back for thrown values that are not errors or have no message", () => {
    expect(errorMessage("offline", "Monitor could not be updated.")).toBe("Monitor could not be updated.");
    expect(errorMessage(new Error(""), "Monitor could not be updated.")).toBe("Monitor could not be updated.");
  });
});

describe("EvaluationEngineDashboard form controls", () => {
  it("names every input, select and textarea on each section", () => {
    for (const section of ["overview", "runs", "monitors", "evaluators", "settings"]) {
      const html = renderToStaticMarkup(createElement(EvaluationEngineDashboard, { projectId: "proj", section }));
      for (const control of html.match(/<(input|textarea|select)\b[^>]*>/g) ?? []) {
        expect(control, section).toMatch(/aria-label="[^"]+"/);
      }
    }
  });
});
