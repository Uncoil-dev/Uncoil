import assert from "node:assert/strict";
import test from "node:test";
import { collectExportRows, exportTruncationNotice } from "./export-pages.ts";

const pages = (total: number, size: number) => async (page: number) => Array.from({ length: Math.max(0, Math.min(size, total - (page - 1) * size)) }, (_, i) => (page - 1) * size + i);

test("collectExportRows: reads every page until the total is reached", async () => {
  const { rows, truncated } = await collectExportRows(450, pages(450, 200));
  assert.equal(rows.length, 450);
  assert.equal(new Set(rows).size, 450);
  assert.equal(truncated, false);
});

test("collectExportRows: stops at the cap and reports the cut", async () => {
  const { rows, truncated } = await collectExportRows(1000, pages(1000, 200), 300);
  assert.equal(rows.length, 300);
  assert.equal(truncated, true);
});

test("collectExportRows: a page that comes back empty ends the loop", async () => {
  const { rows } = await collectExportRows(500, async (page) => (page === 1 ? [1, 2, 3] : []));
  assert.deepEqual(rows, [1, 2, 3]);
});

test("exportTruncationNotice: says how many of the matching traces were exported", () => {
  assert.equal(exportTruncationNotice(12345, 5000), "Exported the first 5,000 of 12,345 traces. Narrow the filters to export the rest.");
});

test("exportTruncationNotice: stays silent when nothing was cut", () => {
  assert.equal(exportTruncationNotice(450, 450), null);
});
