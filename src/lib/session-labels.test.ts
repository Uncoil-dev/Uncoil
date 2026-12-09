import { expect, test, vi } from "vitest";
import type { GroupRow } from "./tinybird-groups";

const sql: string[] = [];
let respond: () => unknown[] = () => [];
vi.mock("./tinybird", () => ({
  INPUT_PREVIEW_EXPR: "INPUT_EXPR",
  sqlString: (v: string) => v.replace(/'/g, "''"),
  tinybirdRows: async (query: string) => { sql.push(query); return respond(); },
}));

const { sessionLabels, withSessionLabels } = await import("./session-labels");
const range = { fromMs: 1_700_000_000_000, toMs: 1_700_000_100_000 };
const row = (id: string) => ({ id, runs: 3, labels: [] }) as unknown as GroupRow;

test("labels come from each session's user messages, in order", async () => {
  respond = () => [
    { id: "calm", input: "How do I reset my password?" },
    { id: "angry", input: "Where is my order?" },
    { id: "angry", input: "That's wrong, this is useless" },
  ];
  const labels = await sessionLabels("p'1", range, ["calm", "angry"]);
  expect(labels.get("calm")).toBeUndefined();
  expect(labels.get("angry")).toEqual(["Possible frustration"]);
  expect(sql.at(-1)).toMatch(/projectId = 'p''1'/);
  expect(sql.at(-1)).toMatch(/sessionId IN \('calm', 'angry'\)/);
  expect(sql.at(-1)).toMatch(/LIMIT 40 BY id/);
});

test("a page of sessions gets labels, and a failed lookup keeps the list", async () => {
  respond = () => [{ id: "a", input: "Get me a real person" }, { id: "a", input: "I want to talk to a human" }];
  const page = await withSessionLabels("p", range, { rows: [row("a"), row("b")] });
  expect(page.rows.map((r) => r.labels)).toEqual([["Possible frustration"], []]);
  respond = () => { throw new Error("down"); };
  const kept = await withSessionLabels("p", range, { rows: [row("a")] });
  expect(kept.rows.map((r) => r.labels)).toEqual([[]]);
});

test("an empty page runs no query", async () => {
  const before = sql.length;
  await withSessionLabels("p", range, { rows: [] });
  expect(sql.length).toBe(before);
});
