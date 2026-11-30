import { expect, test } from "vitest";
import { integrations } from "./integrations-list";

test("integrations page lists each adapter once and only ones the product ships", () => {
  const names = integrations.map((i) => i.name);
  expect(new Set(names).size).toBe(names.length);
  // Redis is only the dashboard's internal cache; the SDKs and ingest endpoint have no support for it.
  expect(names).not.toContain("Redis");
});
