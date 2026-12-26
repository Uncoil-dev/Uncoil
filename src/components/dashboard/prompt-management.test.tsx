import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getFunctionName, type FunctionReference } from "convex/server";

vi.mock("convex/react", () => ({
  useQuery: (ref: FunctionReference<"query">, args: unknown) =>
    args === "skip" ? undefined : getFunctionName(ref) === "projects:myAccess" ? { canChange: true, canAdmin: false, canPay: false } : [{ _id: "p1", name: "support", description: "", versions: [] }],
  useMutation: () => async () => undefined,
}));

import { PromptManagement } from "./prompt-management";

describe("PromptManagement", () => {
  it("gives every text control an accessible name instead of relying on placeholders", () => {
    const html = renderToStaticMarkup(createElement(PromptManagement, { projectId: "proj" }));
    const controls = html.match(/<(input|textarea|select)\b[^>]*>/g) ?? [];
    expect(controls.length).toBeGreaterThanOrEqual(5);
    for (const control of controls) expect(control).toMatch(/aria-label="[^"]+"/);
  });
});
