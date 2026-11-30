import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// The route runs unchanged, including its streaming and paging. Only the external services
// (session, Convex, analytics storage) are stubbed.
const stubs: Record<string, string> = {
  "next/server": `export class NextRequest {} export const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200 }) };`,
  "convex/_generated/api": `export const api = { projectData: { exportProject: "exportProject", exportTables: "exportTables", exportPage: "exportPage" } };`,
  "@/lib/auth-server": `export const isAuthenticated = async () => globalThis.__export.authed;`,
  "@/lib/convex-server": `export const getAuthedConvexClient = async () => ({ query: async (fn, args) => {
    const s = globalThis.__export;
    if (fn === "exportProject" || fn === "exportTables") { if (s.denied) throw new Error("denied"); return fn === "exportProject" ? s.project : s.tables; }
    const pages = s.pages[args.table];
    const index = args.cursor === null ? 0 : Number(args.cursor);
    return { rows: pages[index], isDone: index === pages.length - 1, cursor: String(index + 1) };
  } });`,
  "@/lib/tinybird": `export const exportAnalyticsPage = async (table, _projectId, offset) => globalThis.__export.analytics[table].slice(offset, offset + 2);`,
};
const srcRoot = new URL("../../../../../../", import.meta.url).href;
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    if (specifier.startsWith("@/")) return next(${JSON.stringify(srcRoot)} + specifier.slice(2) + ".ts", context);
    if (/^\\.\\.?\\//.test(specifier) && !/\\.[a-z]+$/.test(specifier) && context.parentURL?.endsWith(".ts")) return next(specifier + ".ts", context);
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

type State = { authed: boolean; denied: boolean; project: unknown; tables: string[]; pages: Record<string, unknown[][]>; analytics: Record<string, unknown[]> };
const g = globalThis as unknown as { __export: State };
const { GET } = await import("./route.ts");
const call = () => GET(undefined as never, { params: Promise.resolve({ projectId: "p1" }) });

beforeEach(() => {
  g.__export = {
    authed: true,
    denied: false,
    project: { name: "My Project" },
    tables: ["runs", "alerts"],
    pages: { runs: [[{ id: 1 }, { id: 2 }], [{ id: 3 }], [{ id: 4 }, { id: 5 }]], alerts: [[]] },
    analytics: { spans: [{ s: 1 }, { s: 2 }, { s: 3 }], evaluation_scores: [] },
  };
});

test("rejects a signed-out request with 401", async () => {
  g.__export.authed = false;
  const res = (await call()) as unknown as { status: number };
  assert.equal(res.status, 401);
});

test("returns 403 with the admin-only message when Convex refuses the export", async () => {
  g.__export.denied = true;
  const res = (await call()) as unknown as { status: number; body: { error: string } };
  assert.equal(res.status, 403);
  assert.equal(res.body.error, "Only project admins can export project data.");
});

test("streams valid JSON with every row once across page boundaries", async () => {
  const res = (await call()) as Response;
  assert.equal(res.status, 200);
  const json = JSON.parse(await res.text());
  assert.equal(typeof json.exportedAt, "string");
  assert.deepEqual(json.project, { name: "My Project" });
  assert.deepEqual(json.data.runs, [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }]);
  assert.deepEqual(json.data.alerts, []);
  assert.deepEqual(json.analytics.spans, [{ s: 1 }, { s: 2 }, { s: 3 }]);
  assert.deepEqual(json.analytics.evaluation_scores, []);
});
