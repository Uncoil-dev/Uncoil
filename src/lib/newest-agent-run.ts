import { SETUP_CHECK_PREFIXES } from "./onboarding-runs";
import { SOURCE, START_MS, STEP_TYPE, sqlString, tinybirdRows } from "./tinybird";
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
 * made after it. It does not win once there are as many lone calls since it began as it has model calls: then the agent's
 * calls are recorded twice, or the agent ran again without its wrapper.
 */
export function pickAgentRun<Run extends RunTimes>(runs: Run[]): Run | null {
  const newest = runs[0];
  if (!newest?.bareCall) return newest ?? null;
  const grouped = runs.find((run) => !run.bareCall);
  if (!grouped || newest.startMs - grouped.endMs > LONE_CALL_GRACE_MS) return newest;
  const loneSince = runs.filter((run) => run.bareCall && run.startMs >= grouped.startMs).length;
  return loneSince > 1 && loneSince >= grouped.modelSteps ? newest : grouped;
}

const idsIn = (text: string, keys: string) => [...text.matchAll(new RegExp(`"(?:${keys})":\\s*"([^"]+)"`, "g"))].map((match) => match[1]);
/** Ids of the tool results in a model call's input: OpenAI chat, OpenAI Responses, Anthropic and the Vercel AI SDK. */
const toolResults = (input: string) =>
  /"role":\s*"tool"|"type":\s*"(?:function_call_output|tool_result)"/.test(input) ? idsIn(input, "tool_call_id|call_id|tool_use_id|toolCallId") : [];

/**
 * Whether a tool ran between these model calls of one run. Results alone do not prove it: a chat's history can hold results
 * from an earlier run. So the model must have asked for a tool in this run. Where the ids it asked for are recorded, one has to
 * come back as a result. The Vercel AI SDK integration records only the names, so there a result has to be added to a
 * conversation that an earlier call of the run already had.
 */
export function ranATool(calls: ModelCall[]): boolean {
  const asked = new Set(calls.flatMap((call) => idsIn(`${call.output}${call.metadata}`, "id|call_id|toolCallId")));
  const askedByName = calls.some((call) => /"toolCalls":\s*\[\s*"/.test(call.metadata));
  const seen = calls.map((call) => ({ conversation: call.input.replace(/[\]}\s]+$/, ""), input: call.input, results: toolResults(call.input) }));
  return seen.some(({ input, results }) =>
    results.some((id) => asked.has(id)) ||
    askedByName && seen.some((earlier) => earlier.conversation !== "" && earlier.results.length < results.length && input.startsWith(earlier.conversation)));
}

/** How the caller recognises its own agent among everything that sends to the project. */
export type AgentIdentity = { source?: string; name?: string };

/**
 * The newest run of the last 7 days from the agent that `agent` describes, or null. A project can hold several agents, so
 * without a description no run is anyone's proof and this returns null. Setup checks and test traces are left out.
 */
export async function newestAgentRun(projectId: string, agent: AgentIdentity): Promise<NewestAgentRun | null> {
  if (!agent.name && !agent.source) return null;
  const project = `projectId = '${sqlString(projectId)}' AND createdAt >= now() - INTERVAL 7 DAY`;
  const ownRuns = SETUP_CHECK_PREFIXES.map((prefix) => `NOT startsWith(runId, '${sqlString(prefix)}')`).join(" AND ");
  // A failed model call is stored as an error step, so its model name is what identifies it.
  const isModelCall = `(${STEP_TYPE} = 'llm' OR modelId != '')`;
  // A name is what the user typed, so it wins over the folder: an agent in a container or on a server has another folder.
  const isAgent = agent.name ? `name = '${sqlString(agent.name)}'` : `max(JSONExtractString(metadata, '${SOURCE}') = '${sqlString(agent.source ?? "")}')`;
  const start = `(toUnixTimestamp(createdAt) * 1000 + JSONExtractUInt(metadata, '${START_MS}'))`;
  const rows = await tinybirdRows<Record<string, string | number>>(`
    SELECT runId, argMinIf(traceName, createdAt, traceName != '') AS name, min(createdAt) AS startedAt, count() AS steps,
      min(${start}) AS startMs, max(${start} + latencyMs) AS endMs, countIf(${isModelCall}) AS modelSteps,
      countIf(${STEP_TYPE} IN ('tool', 'retrieval')) AS toolSteps, max(JSONExtractBool(metadata, 'implicitRoot')) AS bareCall
    FROM ${uniqueSpans(`${project} AND environment != 'sample' AND ${ownRuns}`)}
    GROUP BY runId HAVING ${isAgent} ORDER BY startMs DESC LIMIT 200`);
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

/** The newest run in the project from any agent, so the setup check can say what did arrive when the caller's own run did not. */
export async function newestOtherRun(projectId: string): Promise<{ name: string; startedAt: string } | null> {
  const ownRuns = SETUP_CHECK_PREFIXES.map((prefix) => `NOT startsWith(runId, '${sqlString(prefix)}')`).join(" AND ");
  const [row] = await tinybirdRows<{ name: string; startedAt: string }>(`
    SELECT argMinIf(traceName, createdAt, traceName != '') AS name, min(createdAt) AS startedAt
    FROM spans WHERE projectId = '${sqlString(projectId)}' AND createdAt >= now() - INTERVAL 7 DAY AND environment != 'sample' AND ${ownRuns}
    GROUP BY runId ORDER BY startedAt DESC LIMIT 1`);
  return row ? { name: row.name, startedAt: `${row.startedAt.replace(" ", "T")}Z` } : null;
}
