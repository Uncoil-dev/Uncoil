// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery: () => null }));

const { FixBox } = await import("./fix-box");
const step = { toolName: "check_and_charge", errorType: "tool_error", errorMessage: "Connection reset" };

test("an uncertain payment step with a later success stays unresolved and shows the later success separately", () => {
  const html = renderToStaticMarkup(createElement(FixBox, { step, recovered: false, laterSuccess: true }));
  expect(html).not.toContain("Recovered.");
  expect(html).toContain("A later identical call succeeded");
  expect(html).toContain("check the original request status first");
  expect(html).not.toMatch(/retry check_and_charge|submit the payment again/i);
});

test("a step with no later success shows no later-success note", () => {
  expect(renderToStaticMarkup(createElement(FixBox, { step, recovered: false }))).not.toContain("A later identical call");
});
