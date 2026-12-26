import { expect, it, vi } from "vitest";

vi.mock("@/hooks/use-live-refresh", () => ({ useLiveRefresh: () => {} }));
const { dayIsKnown } = await import("./use-day-usage");

it("keeps the last count when the counter could not be read", () => {
  expect(dayIsKnown({ available: false, day: null })).toBe(false);
  expect(dayIsKnown(null)).toBe(false);
  expect(dayIsKnown({ available: true, day: null })).toBe(true);
  expect(dayIsKnown({ available: true, day: { used: 1, limit: 10_000, refused: false } })).toBe(true);
});
