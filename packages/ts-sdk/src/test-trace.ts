import { formatReport, runDoctor, type DoctorOptions } from "./doctor";
import { dashboardUrl } from "./open";
import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export interface TestTraceResult {
  ok: boolean;
  runId?: string;
  url?: string;
  /** Plain-language outcome, or the diagnosis when sending failed. */
  message: string;
}

const rid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** Sends one small run (model call, tool call, final answer) and returns where to see it. Never throws. */
export async function runTestTrace(options: DoctorOptions = {}): Promise<TestTraceResult> {
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  const region: UncoilRegion = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : process.env.UNCOIL_REGION?.toLowerCase() === "us" ? "us" : "eu");
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
  const timeoutMs = options.timeoutMs ?? 10_000;
  const diagnose = async (reason: string): Promise<TestTraceResult> => {
    const report = await runDoctor({ ...options, send: false });
    return { ok: false, message: `${reason}\n\n${formatReport(report)}` };
  };
  if (!apiKey) return diagnose("No test trace was sent: there is no API key.");

  const runId = `test_trace_${rid()}`;
  const start = Date.now();
  const spanId = (n: string) => `${runId}_${n}`;
  const at = (offset: number) => new Date(start + offset).toISOString();
  const base = { runId, traceName: "Uncoil test trace", tags: ["uncoil-test-trace"], metadata: { source: "uncoil test-trace", sdk: "ts" } };
  const spans = [
    { ...base, spanId: spanId("llm"), spanType: "llm_call", modelId: "uncoil-test", createdAt: at(0), latencyMs: 420, inputTokens: 24, outputTokens: 12, input: "What is the weather in Oslo?", output: "I should call the weather tool." },
    { ...base, spanId: spanId("tool"), parentSpanId: spanId("llm"), spanType: "tool_call", toolName: "get_weather", createdAt: at(420), latencyMs: 180, input: { city: "Oslo" }, output: { tempC: 4, sky: "clear" } },
    { ...base, spanId: spanId("final"), parentSpanId: spanId("llm"), spanType: "run_end", toolName: "final_answer", createdAt: at(600), latencyMs: 310, input: "Oslo: 4C, clear", output: "It is 4°C and clear in Oslo." },
  ];
  try {
    for (const span of spans) {
      const response = await fetch(`${host}/api/ingest`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(span),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) return diagnose(`Uncoil did not accept the test trace (HTTP ${response.status}).`);
    }
  } catch {
    return diagnose(`The test trace could not be sent to ${host}.`);
  }

  let projectId: string | undefined;
  try {
    const response = await fetch(`${host}/api/sdk/whoami`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(timeoutMs) });
    if (response.ok) projectId = ((await response.json()) as { projectId?: string }).projectId;
  } catch { /* the run was sent; fall back to the dashboard root */ }
  const url = dashboardUrl({ region, host, projectId: projectId ?? options.projectId, runId: projectId || options.projectId ? runId : undefined });
  return { ok: true, runId, url, message: `Sent a 3-step test run (model call, tool call, final answer). Your key and connection work.\nOpen it: ${url}\nIt is not from your agent. Run your agent once, then \`npx "@uncoil.dev/sdk" doctor\` to confirm its run arrived.` };
}
