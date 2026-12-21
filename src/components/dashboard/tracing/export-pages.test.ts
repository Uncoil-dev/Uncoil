import assert from "node:assert/strict";
import test from "node:test";
import { collectExportRows } from "./export-pages.ts";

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

test("collectExportRows: runs arriving mid-export shift pages without repeating rows", async () => {
  // Newest first: after page 1 is read, two new runs push the older ones down.
  const older = ["r5", "r4", "r3", "r2", "r1"];
  const load = async (page: number) => {
    const list = page === 1 ? older : ["n2", "n1", ...older];
    return list.slice((page - 1) * 3, page * 3);
  };
  const { rows } = await collectExportRows(5, load, undefined, (r) => r);
  assert.deepEqual(rows, ["r5", "r4", "r3", "r2", "r1"]);
});

test("collectExportRows: a server repeating the same page stops after bounded retries and is marked incomplete", async () => {
  let calls = 0;
  const load = async () => { calls++; return [{ id: "a" }, { id: "b" }]; };
  const { rows, incomplete } = await collectExportRows(100, load, undefined, (r) => r.id);
  assert.deepEqual(rows.map((r) => r.id), ["a", "b"]);
  assert.equal(incomplete, true);
  assert.ok(calls <= 4, `expected a few calls, got ${calls}`);
});

test("collectExportRows: a short result is incomplete, a full one is not", async () => {
  assert.equal((await collectExportRows(500, async (page) => (page === 1 ? [1, 2, 3] : []))).incomplete, true);
  assert.equal((await collectExportRows(450, pages(450, 200))).incomplete, false);
  assert.equal((await collectExportRows(1000, pages(1000, 200), 300)).incomplete, false);
});

test("collectExportRows: duplicate ids are kept once and the cap counts unique rows", async () => {
  const load = async (page: number) => [[{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }], [{ id: "d" }], []][page - 1] ?? [];
  const { rows } = await collectExportRows(4, load, 4, (r) => r.id);
  assert.deepEqual(rows.map((r) => r.id), ["a", "b", "c", "d"]);
});
