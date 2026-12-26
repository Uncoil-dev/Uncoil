import { NextRequest } from "next/server";
import { expect, it } from "vitest";
import { GET } from "./route";

it("answers the page's own request for the filter counts", async () => {
  const to = Date.now();
  const body = await (await GET(new NextRequest(`http://localhost/api/projects/demo/traces?from=${to - 7 * 86_400_000}&to=${to}&facets=only`))).json();
  expect(body.rows).toBeUndefined();
  expect(body.facets.traceName.map((entry: { value: string }) => entry.value)).toContain("support-agent");
  expect(body.facets.traceName.every((entry: { traces: number }) => entry.traces > 0)).toBe(true);
});
