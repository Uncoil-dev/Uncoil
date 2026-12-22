import { SETUP_CHECK_PREFIXES } from "./onboarding-runs";
import { START_MS, STEP_TYPE, sqlString, tinybirdRows } from "./tinybird";
import { uniqueSpans } from "./trace-list-sql";

export type NewestAgentRun = {
  runId: string; name: string; startedAt: string; steps: number; modelSteps: number;
  /** Tool and retrieval steps: either one shows the user what their tool did. */
  toolSteps: number;
  /** The run is one bare model call the SDK gave its own run, because no agent run was open around it. */
  bareCall: boolean;
  /** A tool ran during the run, but no tool step was recorded. */
  missingTools: boolean;
};

/** Start and end are in milliseconds. */
export type RunTimes = { runId: string; startMs: number; endMs: number; modelSteps: number; bareCall: boolean };
export type ModelCall = { input: string; output: string; metadata: string };

/** How long after an agent run a lone model call, such as one that writes a chat title, does not take its place. */
const LONE_CALL_GRACE_MS = 60 * 60 * 1000;

/**
 * Picks the run that shows how the agent is recorded, from runs sorted newest first. An agent run wins over lone model calls
 * made after it. It does not win when its own calls were also recorded as lone runs next to it, since that setup counts
 * every call twice.
 */
export function pickAgentRun<Run extends RunTimes>(runs: Run[]): Run | null {
  const newest = runs[0];
  if (!newest?.bareCall) return newest ?? null;
  const grouped = runs.find((run) => !run.bareCall);
  if (!grouped || newest.startMs - grouped.endMs > LONE_CALL_GRACE_MS) return newest;
  const alongside = runs.filter((run) => run.bareCall && run.startMs >= grouped.startMs && run.startMs <= grouped.endMs).length;
  return alongside > 1 && alongside >= grouped.modelSteps ? newest : grouped;
}

const idsIn = (text: string, keys: string) => [...text.matchAll(new RegExp(`"(?:${keys})":\\s*"([^"]+)"`, "g"))].map((match) => match[1]);
/** Ids of the tool results in a model call's input: OpenAI chat, OpenAI Responses, Anthropic and the Vercel AI SDK. */
const toolResults = (input: string) =>
  /"role":\s*"tool"|"type":\s*"(?:function_call_output|tool_result)"/.test(input) ? idsIn(input, "tool_call_id|call_id|tool_use_id|toolCallId") : [];

/**
 * Whether a tool ran between these model calls of one run. Results alone do not prove it: a chat's history can hold results
 * from an earlier run. So either the model asked for that tool in this run, or a result was added to a conversation that an
 * earlier call of the run already had. Not every integration records the ids the model asked for, hence the second test.
 */
export function ranATool(calls: ModelCall[]): boolean {
  const asked = new Set(calls.flatMap((call) => idsIn(`${call.output}${call.metadata}`, "id|call_id|toolCallId")));
  const seen = calls.map((call) => ({ conversation: call.input.replace(/[\]}\s]+$/, ""), input: call.input, results: toolResults(call.input) }));
  return seen.some(({ input, results }) =>
    results.some((id) => asked.has(id)) ||
    seen.some((earlier) => earlier.conversation !== "" && earlier.results.length < results.length && input.startsWith(earlier.conversation)));
}

/** The newest run of the last 7 days that came from the project's own agent, or null. Setup checks and test traces are left out. */
export async function newestAgentRun(projectId: string): Promise<NewestAgentRun | null> {
  const project = `projectId = '${sqlString(projectId)}' AND createdAt >= now() - INTERVAL 7 DAY`;
  const ownRuns = SETUP_CHECK_PREFIXES.map((prefix) => `NOT startsWith(runId, '${sqlString(prefix)}')`).join(" AND ");
  // A failed model call is stored as an error step, so its model name is what identifies it.
  const isModelCall = `(${STEP_TYPE} = 'llm' OR modelId != '')`;
  const start = `(toUnixTimestamp(createdAt) * 1000 + JSONExtractUInt(metadata, '${START_MS}'))`;
  const rows = await tinybirdRows<Record<string, string | number>>(`
    SELECT runId, argMinIf(traceName, createdAt, traceName != '') AS name, min(createdAt) AS startedAt, count() AS steps,
      min(${start}) AS startMs, max(${start} + latencyMs) AS endMs, countIf(${isModelCall}) AS modelSteps,
      countIf(${STEP_TYPE} IN ('tool', 'retrieval')) AS toolSteps, max(JSONExtractBool(metadata, 'implicitRoot')) AS bareCall
    FROM ${uniqueSpans(`${project} AND environment != 'sample' AND ${ownRuns}`)}
    GROUP BY runId ORDER BY startMs DESC LIMIT 200`);
  const run = pickAgentRun(rows.map((row) => ({
    runId: String(row.runId), name: String(row.name), startedAt: `${String(row.startedAt).replace(" ", "T")}Z`, steps: Number(row.steps),
    startMs: Number(row.startMs), endMs: Number(row.endMs), modelSteps: Number(row.modelSteps), toolSteps: Number(row.toolSteps), bareCall: Number(row.bareCall) === 1,
  })));
  if (!run) return null;
  const { runId, name, startedAt, steps, modelSteps, toolSteps, bareCall } = run;
  // A tool that goes unrecorded shows within the first few model calls, so a long run is not read whole.
  const calls = toolSteps > 0 || modelSteps < 2 ? [] : await tinybirdRows<ModelCall>(`
    SELECT substring(input, 1, 200000) AS input, output, metadata
    FROM ${uniqueSpans(`${project} AND runId = '${sqlString(runId)}'`)}
    WHERE ${isModelCall} ORDER BY ${start} LIMIT 20`);
  return { runId, name, startedAt, steps, modelSteps, toolSteps, bareCall, missingTools: ranATool(calls) };
}
