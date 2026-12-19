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

test("once the first trace is in, a small prompt asks first and keeps the questions out of the page", () => {
  const out = html(true);
  expect(out).toContain("Help us out?");
  expect(out).toMatch(/<button[^>]*>\s*Sure/);
  expect(out).toMatch(/<button[^>]*>\s*Not now/);
  expect(out).not.toContain("How did you hear about us?");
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
