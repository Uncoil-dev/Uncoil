// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

let mine: unknown = null;
vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery: (_fn: unknown, args: unknown) => (args === "skip" ? undefined : mine) }));
// The card reads the browser's "already answered" flag; server rendering has no storage, so treat it as unset.
vi.mock("react", async (orig) => {
  const react = await orig<typeof import("react")>();
  return { ...react, useSyncExternalStore: (_s: unknown, get: () => unknown) => get() };
});
vi.mock("@/lib/safe-storage", () => ({ readLocalStorage: () => null, writeLocalStorage: () => {} }));

const { HelpUsCard } = await import("./help-us-card");
const html = (hasTrace: boolean) => renderToStaticMarkup(createElement(HelpUsCard, { hasTrace }));

beforeEach(() => { mine = null; });

test("asks the three questions once the first trace is in, with Skip and a disabled Send", () => {
  const out = html(true);
  expect(out).toContain("Help us out?");
  expect(out).toContain("How did you hear about us?");
  expect(out).toContain("How big is your team?");
  expect(out).toContain("Skip");
  expect(out).toMatch(/<button[^>]*disabled[^>]*>\s*Send/);
});

test("stays away before the first trace and after an answer", () => {
  expect(html(false)).toBe("");
  mine = { surveyStatus: "answered", surveySkips: 0, firstFixAt: null, fixRatedAt: null };
  expect(html(true)).toBe("");
});

test("a skipped card returns only after the first fix", () => {
  mine = { surveyStatus: "skipped", surveySkips: 1, firstFixAt: null, fixRatedAt: null };
  expect(html(true)).toBe("");
  mine = { surveyStatus: "skipped", surveySkips: 1, firstFixAt: 1, fixRatedAt: null };
  expect(html(true)).toContain("Help us out?");
});
