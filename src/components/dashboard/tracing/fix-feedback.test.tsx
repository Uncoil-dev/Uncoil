// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

let mine: unknown = null;
vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery: () => mine }));

const { FixFeedback } = await import("./fix-feedback");

test("asks Did that help? with a thumb up and a thumb down", () => {
  const out = renderToStaticMarkup(createElement(FixFeedback));
  expect(out).toContain("Did that help?");
  expect(out).toContain('aria-label="Yes, it helped"');
  expect(out).toContain('aria-label="No, it did not help"');
});

test("never asks an account that already rated a fix", () => {
  mine = { surveyStatus: null, surveySkips: 0, firstFixAt: 1, fixRatedAt: 2 };
  expect(renderToStaticMarkup(createElement(FixFeedback))).toBe("");
});
