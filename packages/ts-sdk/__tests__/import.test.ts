import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCommand } from "../src/cli";
import { batchOtlp, countOtlp, formatImportSummary, mapGatewayRow, mapLangfuseRow, mapLangSmithRow, mapPortkeyRow, mapUsageRow, parseGatewayExport, runImport, type ImportFormat, type ImportOptions } from "../src/import";

afterEach(() => vi.unstubAllGlobals());

const row = {
  request_id: "req-1", created_at: "2026-12-01T10:00:00Z", model: "gpt-4o-mini",
  request_body: { model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] },
  response_body: { choices: [{ message: { content: "hello" } }] },
  prompt_tokens: 12, completion_tokens: 3, latency: 840, cost: 0.0002, user_id: "user-7",
  properties: { "Session-Id": "sess-9", team: "support" }, status: 200,
};

describe("trace exports with nested steps", () => {
  it("keeps a Langfuse trace as one run with its step tree, tokens, cost and error", () => {
    const root = mapLangfuseRow({ id: "o1", traceId: "t1", type: "SPAN", name: "agent", startTime: "2026-12-01T10:00:00.000Z", endTime: "2026-12-01T10:00:02.000Z", userId: "u1", sessionId: "s1" })!;
    const llm = mapLangfuseRow({ id: "o2", trace_id: "t1", parent_observation_id: "o1", type: "GENERATION", name: "answer", model: "gpt-4o", start_time: "2026-12-01T10:00:00.500Z", end_time: "2026-12-01T10:00:01.400Z", usage_details: { input: 30, output: 7 }, cost_details: { total: 0.0004 }, level: "ERROR", status_message: "rate limited", metadata: '{"team":"x"}' })!;
    expect(root).toMatchObject({ runId: "import_langfuse_t1", traceName: "agent", spanType: "agent", latencyMs: 2000, endUserId: "u1", sessionId: "s1" });
    expect(llm).toMatchObject({ runId: root.runId, parentSpanId: root.spanId, spanType: "llm_call", modelId: "gpt-4o", inputTokens: 30, outputTokens: 7, costUsd: 0.0004, latencyMs: 900, errorMessage: "rate limited" });
    expect(llm.metadata).toEqual({ team: "x", step: "answer", source: "langfuse-import" });
    expect(mapLangfuseRow({ type: "SPAN" })).toBeNull();
    const unnamed = mapLangfuseRow({ id: "o3", name: null, type: null, startTime: "2026-12-01 10:00:00" })!;
    expect(unnamed).toMatchObject({ traceName: undefined, spanType: "agent", createdAt: "2026-12-01T10:00:00.000Z" });
    expect(unnamed.metadata).toEqual({ source: "langfuse-import" });
  });

  it("reads LangSmith runs: model and thread from metadata, zone-less UTC times, the project id left out", () => {
    const tool = mapLangSmithRow({ id: "r2", trace_id: "r1", parent_run_id: "r1", run_type: "tool", name: "search", session_id: "project-1", start_time: "2026-12-01T10:00:00.250", end_time: "2026-12-01T10:00:01", error: "Timeout", extra: { metadata: { thread_id: "th-1", user_id: "u2", ls_provider: "openai" } } })!;
    expect(tool).toMatchObject({ runId: "import_langsmith_r1", parentSpanId: "import_langsmith_r1", spanType: "tool_call", toolName: "search", createdAt: "2026-12-01T10:00:00.250Z", latencyMs: 750, sessionId: "th-1", endUserId: "u2", errorType: "imported_error", errorMessage: "Timeout" });
    expect(tool.metadata).toEqual({ thread_id: "th-1", user_id: "u2", step: "search", source: "langsmith-import" });
    const llm = mapLangSmithRow({ id: "r3", run_type: "llm", prompt_tokens: 9, completion_tokens: 4, total_cost: 0.001, extra: { invocation_params: { model: "claude-sonnet-4-5" } } })!;
    expect(llm).toMatchObject({ runId: "import_langsmith_r3", traceName: undefined, modelId: "claude-sonnet-4-5", inputTokens: 9, outputTokens: 4, costUsd: 0.001 });
    expect(parseGatewayExport(JSON.stringify({ runs: [{ id: "a" }, { id: "b" }] }))).toHaveLength(2);
  });
});

describe("Portkey log export mapping", () => {
  const log = {
    id: "log-1", trace_id: "tr-1", created_at: "2026-12-01T10:00:00Z", ai_org: "openai", ai_model: "gpt-4o",
    request: { model: "gpt-4o", messages: [] }, response: { choices: [] }, req_units: 40, res_units: 8,
    cost: 0.25, cost_currency: "USD", response_time: 912, response_status_code: 500,
    metadata: { _user: "user-3", feature: "search" },
  };

  it("converts cost from cents, groups by trace id and reads Portkey's field names", () => {
    const span = mapPortkeyRow(log)!;
    expect(span).toMatchObject({ spanId: "import_portkey_log-1", runId: "import_portkey_tr-1", modelId: "gpt-4o", inputTokens: 40, outputTokens: 8, costUsd: 0.0025, latencyMs: 912, endUserId: "user-3", errorType: "http_error", tags: ["portkey-import"] });
    expect(span.metadata).toEqual({ feature: "search", provider: "openai", source: "portkey-import" });
  });

  it("puts logs from one trace in one run, reads metadata sent as JSON text and drops non-USD cost", () => {
    const second = mapPortkeyRow({ ...log, id: "log-2", metadata: '{"_user":"user-3"}', cost: 30, cost_currency: "EUR" })!;
    expect(second.runId).toBe(mapPortkeyRow(log)!.runId);
    expect(second.spanId).not.toBe(mapPortkeyRow(log)!.spanId);
    expect(second.endUserId).toBe("user-3");
    expect(second.costUsd).toBeUndefined();
  });

  it("skips logs without an id and accepts the token field names of the export API", () => {
    expect(mapPortkeyRow({ ai_model: "gpt-4o" })).toBeNull();
    expect(mapPortkeyRow({ id: "log-2", request_tokens: 5, response_tokens: 2 })).toMatchObject({ runId: "import_portkey_log-2", inputTokens: 5, outputTokens: 2 });
  });
});

describe("gateway export mapping", () => {
  it("maps tokens, latency, cost, user, session and custom properties", () => {
    const span = mapGatewayRow(row)!;
    expect(span).toMatchObject({ runId: "import_req-1", modelId: "gpt-4o-mini", inputTokens: 12, outputTokens: 3, latencyMs: 840, costUsd: 0.0002, endUserId: "user-7", sessionId: "sess-9", createdAt: "2026-12-01T10:00:00.000Z" });
    expect(span.metadata).toEqual({ team: "support", source: "gateway-import" });
    expect(span.errorType).toBeUndefined();
  });

  it("marks failed requests and skips rows without an id", () => {
    expect(mapGatewayRow({ ...row, status: 429 })?.errorMessage).toBe("Request failed with status 429");
    expect(mapGatewayRow({ model: "x" })).toBeNull();
  });

  it("reads Helicone's export: the session id property and a CSV keyed by response id", () => {
    const csv = 'response_id,response_status,request_created_at,request_properties,request_user_id,model,prompt_tokens,completion_tokens,latency,cost\n"resp-1","200","2026-12-01T10:00:00Z","{""Helicone-Session-Id"":""sess-4"",""team"":""x""}","u-1","gpt-4o","5","2","300","0.001"\n';
    const span = mapGatewayRow(parseGatewayExport(csv)[0])!;
    expect(span).toMatchObject({ runId: "import_resp-1", sessionId: "sess-4", endUserId: "u-1", latencyMs: 300, costUsd: 0.001 });
    expect(span.metadata).toEqual({ team: "x", source: "gateway-import" });
  });

  it("reads CSV with quoted JSON bodies", () => {
    const csv = 'request_id,model,request_body,prompt_tokens,properties\nr1,gpt-4o,"{""a"": ""line1\\nline2""}",5,"{""team"":""x""}"\n';
    const [parsed] = parseGatewayExport(csv);
    const span = mapGatewayRow(parsed)!;
    expect(span.input).toEqual({ a: "line1\nline2" });
    expect(span.inputTokens).toBe(5);
    expect(span.metadata?.team).toBe("x");
  });

  it("reads JSON arrays, wrapped data and JSON lines", () => {
    expect(parseGatewayExport(JSON.stringify([row]))).toHaveLength(1);
    expect(parseGatewayExport(JSON.stringify({ data: [row, row] }))).toHaveLength(2);
    expect(parseGatewayExport(`${JSON.stringify(row)}\n${JSON.stringify(row)}\n`)).toHaveLength(2);
  });
});

describe("import command", () => {
  const file = () => {
    const path = join(mkdtempSync(join(tmpdir(), "import-")), "export.json");
    writeFileSync(path, JSON.stringify([row, { model: "no-id" }, { ...row, request_id: "req-2" }]));
    return path;
  };

  it("is picked from the first argument", () => {
    expect(parseCommand(["import", "f.json"])).toEqual({ command: "import", args: ["f.json"] });
  });

  it("dry run counts rows and sends nothing, even without a key", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const summary = await runImport(file(), { dryRun: true });
    expect(summary).toEqual({ rows: 3, sent: 0, failed: 0, skipped: 1, dryRun: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(formatImportSummary(summary)).toBe("Dry run: 2 of 3 rows would be imported, 1 skipped (no request id or model).");
  });

  it("posts one span per valid row with the key", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const summary = await runImport(file(), { apiKey: "uncoil_sk_live_xxxxxxxxxxxx", host: "https://example.test" });
    expect(summary).toMatchObject({ sent: 2, failed: 0, skipped: 1 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.test/api/ingest");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer uncoil_sk_live_xxxxxxxxxxxx");
  });

  it("stops on a rejected key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await expect(runImport(file(), { apiKey: "uncoil_sk_live_xxxxxxxxxxxx", host: "https://example.test" })).rejects.toThrow(/rejected the API key/);
  });
});

describe("rows without a timestamp, latency or body", () => {
  it("are sent with the fields ingest requires", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "usage-")), "usage.csv");
    writeFileSync(path, "model,input_tokens,output_tokens,cost\ngpt-4o,10,5,0.001\n");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await runImport(path, { format: "usage-csv", apiKey: "uncoil_sk_live_xxxxxxxxxxxx", host: "https://example.test" });
    const sent = JSON.parse(((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]).body as string);
    expect(Number.isNaN(Date.parse(sent.createdAt))).toBe(false);
    expect(sent.latencyMs).toBe(0);
    expect(sent.input).toBe("");
  });
});

describe("with content capture off", () => {
  const run = async (format: ImportFormat, data: unknown, options: ImportOptions = {}) => {
    vi.stubEnv("UNCOIL_CAPTURE_CONTENT", "false");
    const path = join(mkdtempSync(join(tmpdir(), "import-")), "export.json");
    writeFileSync(path, JSON.stringify(data));
    return runImport(path, { format, apiKey: "uncoil_sk_live_xxxxxxxxxxxx", host: "https://example.test", ...options });
  };
  afterEach(() => vi.unstubAllEnvs());

  it.each<[ImportFormat, Record<string, unknown>]>([
    ["gateway-json", { ...row, request_body: { messages: [{ role: "user", content: "PRIVATE" }] }, response_body: "PRIVATE" }],
    ["portkey-json", { id: "log-1", ai_model: "gpt-4o", request: "PRIVATE", response: "PRIVATE", req_units: 12, res_units: 3 }],
    ["langfuse-json", { id: "o1", type: "GENERATION", input: "PRIVATE", output: "PRIVATE", level: "ERROR", statusMessage: "PRIVATE", usage: { input: 12, output: 3 } }],
    ["langsmith-json", { id: "r1", run_type: "llm", inputs: { q: "PRIVATE" }, outputs: { a: "PRIVATE" }, error: "PRIVATE", prompt_tokens: 12, completion_tokens: 3 }],
  ])("sends %s rows without their text", async (format, data) => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await run(format, [data])).toMatchObject({ sent: 1 });
    const body = String(fetchMock.mock.calls[0][1].body);
    expect(JSON.parse(body)).toMatchObject({ input: "", output: "", inputTokens: 12, outputTokens: 3, metadata: { contentRecorded: false } });
    expect(body).not.toContain("PRIVATE");
  });

  it.each([true, false])("refuses an OTLP file, which is sent as it is (dry run: %s)", async (dryRun) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(run("otlp-json", { resourceSpans: [] }, { dryRun })).rejects.toThrow(/UNCOIL_CAPTURE_CONTENT=true/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("rate limiting", () => {
  it("stops sending after a 429 instead of hitting the key again", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "import-")), "export.json");
    writeFileSync(path, JSON.stringify([row, { ...row, request_id: "req-2" }, { ...row, request_id: "req-3" }]));
    const fetchMock = vi.fn(async () => new Response("{}", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(runImport(path, { apiKey: "uncoil_sk_live_xxxxxxxxxxxx", host: "https://example.test" })).rejects.toThrow(/rate limiting/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("usage CSV import", () => {
  const csv = "timestamp,model,input_tokens,output_tokens,cost\n2026-12-01T10:00:00Z,gpt-4o,1200,300,0.0105\n2026-12-01T10:00:00Z,gpt-4o,1200,300,0.0105\n,,,,\nnot-a-date,claude-x,5,6,\n";

  it("maps a usage row to one llm call without bodies", () => {
    const [first] = parseGatewayExport(csv);
    const span = mapUsageRow(first, 0)!;
    expect(span).toMatchObject({ spanType: "llm_call", modelId: "gpt-4o", inputTokens: 1200, outputTokens: 300, costUsd: 0.0105, createdAt: "2026-12-01T10:00:00.000Z" });
    expect(span.metadata).toEqual({ source: "usage-csv" });
    expect(span.input).toBeUndefined();
  });

  it("gives identical rows different ids and the same row the same id on re-import", () => {
    const rows = parseGatewayExport(csv);
    const ids = rows.map((r, i) => mapUsageRow(r, i)?.runId);
    expect(ids[0]).not.toBe(ids[1]);
    expect(mapUsageRow(rows[0], 0)?.runId).toBe(ids[0]);
  });

  it("skips rows with no model and counts them in a dry run", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "usage-")), "usage.csv");
    writeFileSync(path, csv);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const summary = await runImport(path, { dryRun: true, format: "usage-csv" });
    expect(summary).toMatchObject({ rows: 3, skipped: 0, dryRun: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("OTLP file import", () => {
  const span = (traceId: string, n: number) => ({ traceId, spanId: `s${n}`, name: "step" });
  const doc = {
    resourceSpans: [{ resource: { attributes: [] }, scopeSpans: [{ scope: { name: "x" }, spans: Array.from({ length: 250 }, (_, i) => span(i < 150 ? "t1" : "t2", i)) }] }],
  };

  it("counts spans and distinct traces", () => {
    expect(countOtlp(doc)).toEqual({ spans: 250, traces: 2 });
  });

  it("batches at 100 spans and keeps resource and scope", () => {
    const batches = batchOtlp(doc);
    expect(batches.map((b) => countOtlp(b).spans)).toEqual([100, 100, 50]);
    expect(batches[0].resourceSpans[0]).toMatchObject({ resource: { attributes: [] }, scopeSpans: [{ scope: { name: "x" } }] });
  });

  it("posts batches to /api/otel and dry run sends nothing", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "otlp-")), "t.json");
    writeFileSync(path, JSON.stringify(doc));
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    const dry = await runImport(path, { format: "otlp-json", dryRun: true });
    expect(dry).toMatchObject({ rows: 250, traces: 2, sent: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    const done = await runImport(path, { format: "otlp-json", apiKey: "uncoil_sk_live_xxxxxxxxxxxx", host: "https://h.test" });
    expect(done.sent).toBe(250);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toBe("https://h.test/api/otel");
    expect(formatImportSummary(dry)).toBe("Dry run: 250 spans in 2 traces would be imported.");
  });
});
