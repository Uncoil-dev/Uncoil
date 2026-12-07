import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCommand } from "../src/cli";
import { formatImportSummary, mapGatewayRow, mapUsageRow, parseGatewayExport, runImport } from "../src/import";

afterEach(() => vi.unstubAllGlobals());

const row = {
  request_id: "req-1", created_at: "2026-12-01T10:00:00Z", model: "gpt-4o-mini",
  request_body: { model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] },
  response_body: { choices: [{ message: { content: "hello" } }] },
  prompt_tokens: 12, completion_tokens: 3, latency: 840, cost: 0.0002, user_id: "user-7",
  properties: { "Session-Id": "sess-9", team: "support" }, status: 200,
};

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
