import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PlaywrightReporter, eventToSpan } from "../dist/index.js";

test("event contract maps browser events to ingest-compatible spans", () => {
  const span = eventToSpan({
    eventType: "network_request",
    name: "GET /api/orders",
    status: "passed",
    startedAt: "2026-08-20T10:00:00.000Z",
    durationMs: 42,
    metadata: { statusCode: 200 },
  }, { runId: "run-1", environment: "ci" });

  assert.equal(span.runId, "run-1");
  assert.equal(span.spanType, "network_request");
  assert.equal(span.latencyMs, 42);
  assert.equal(span.metadata.eventType, "network_request");
  assert.equal(span.metadata.statusCode, 200);
  assert.equal(span.input, '{"name":"GET /api/orders"}');
});

test("reporter flushes manual events and the final run event", async () => {
  const spans = [];
  const reporter = new PlaywrightReporter({ runId: "run-2", transport: (span) => spans.push(span) });
  reporter.recordBrowserAction("click submit", { selector: "button[type=submit]" });
  reporter.recordConsoleError("page error", { source: "browser" });
  await reporter.onEnd({ status: "failed" });

  assert.equal(spans.length, 3);
  assert.equal(spans[0].spanType, "browser_action");
  assert.equal(spans[1].errorMessage, "page error");
  assert.equal(spans[2].spanType, "error");
  assert.equal(spans[2].errorMessage, "Playwright run ended as failed");
  assert.equal(spans[2].spanId, "run-2:run_end");
});

test("preserves the uploaded Playwright trace artifact URL", async () => {
  const spans = [];
  const reporter = new PlaywrightReporter({
    runId: "run-3",
    traceArtifactUrl: "https://artifacts.example.test/run-3/trace.zip",
    transport: (span) => spans.push(span),
  });

  reporter.recordTraceArtifact({ name: "trace.zip", contentType: "application/zip" });
  await reporter.onEnd({ status: "passed" });

  assert.equal(spans[0].spanType, "trace_artifact");
  assert.deepEqual(spans[0].attachments, [{
    name: "trace.zip",
    contentType: "application/zip",
    url: "https://artifacts.example.test/run-3/trace.zip",
  }]);
});

test("Playwright loads the reporter by name from a config, and a failing test ends the run as failed", async () => {
  const spans = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    spans.push(JSON.parse(body));
    response.end("{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  // Installed the way npm does it for a local folder, so the name is looked up through the package's `exports`.
  const root = fileURLToPath(new URL("..", import.meta.url));
  const installed = `${root}node_modules/@uncoil/playwright`;
  mkdirSync(`${root}node_modules/@uncoil`, { recursive: true });
  rmSync(installed, { recursive: true, force: true });
  symlinkSync(root, installed, "junction");
  const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
  const env = { ...process.env, UNCOIL_API_KEY: "uncoil_sk_live_eu_test", UNCOIL_HOST: `http://127.0.0.1:${server.address().port}` };
  delete env.NODE_TEST_CONTEXT;
  const output = await new Promise((resolve) => {
    execFile(process.execPath, [cli, "test"], { cwd: `${root}test/project`, env }, (_error, stdout, stderr) => resolve(stdout + stderr));
  });
  server.close();

  const end = spans.find((span) => span.spanId === `${span.runId}:run_end`);
  assert.equal(end?.spanType, "error", output);
  assert.ok(spans.some((span) => span.spanType === "test_step" && span.errorMessage), output);
});
