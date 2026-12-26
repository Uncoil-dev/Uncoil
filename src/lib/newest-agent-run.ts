import { SETUP_CHECK_PREFIXES } from "./onboarding-runs";
import { STEP_TYPE, sqlString, tinybirdRows } from "./tinybird";
import { RUN_NAME, START_MS_EXPR, uniqueSpans } from "./trace-list-sql";

/** The setup check gives up on a slow answer, so a query stops well before that. */
const LIMITS = { max_execution_time: "3" };

export type NewestAgentRun = {
  runId: string; name: string; startedAt: string; endedAt: string; steps: number; modelSteps: number;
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
 * made after it. It does not win when each of its own calls was also recorded as a lone run, since that setup counts every
 * call twice.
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
 * Whether a tool ran between these model calls. Results alone do not prove it: a chat's history can hold results
 * from an earlier run. So the model must have asked for a tool in one of these calls. Where the ids it asked for are recorded, one has to
 * come back as a result. The Vercel AI SDK integration records only the names, so there a result has to be added to a
 * conversation that another of these calls already had.
 */
export function ranATool(calls: ModelCall[]): boolean {
  const asked = new Set(calls.flatMap((call) => idsIn(`${call.output}${call.metadata}`, "id|call_id|toolCallId")));
  const askedByName = calls.some((call) => /"toolCalls":\s*\[\s*"/.test(call.metadata));
  const seen = calls.map((call) => ({ conversation: call.input.replace(/[\]}\s]+$/, ""), input: call.input, results: toolResults(call.input) }));
  return seen.some(({ input, results }) =>
    results.some((id) => asked.has(id)) ||
    askedByName && seen.some((earlier) => earlier.conversation !== "" && earlier.results.length < results.length && input.startsWith(earlier.conversation)));
}

/** How the caller recognises its own agent among everything that sends to the project: ids of the runs it made, or their name. */
export type AgentIdentity = { runIds?: string[]; name?: string };

/**
 * The newest run of the last 7 days from the agent that `agent` describes, or null. A project can hold several agents, so
 * without a description no run is anyone's proof and this returns null. Setup checks and test traces are left out.
 */
export async function newestAgentRun(projectId: string, agent: AgentIdentity): Promise<NewestAgentRun | null> {
  if (!agent.name && !agent.runIds?.length) return null;
  const project = `projectId = '${sqlString(projectId)}' AND createdAt >= now() - INTERVAL 7 DAY`;
  const ownRuns = SETUP_CHECK_PREFIXES.map((prefix) => `NOT startsWith(runId, '${sqlString(prefix)}')`).join(" AND ");
  // A failed model call is stored as an error step, so its model name is what identifies it.
  const isModelCall = `(${STEP_TYPE} = 'llm' OR modelId != '')`;
  const idIn = (runIds: string[]) => `runId IN (${runIds.map((id) => `'${sqlString(id)}'`).join(", ")})`;
  // A name is what the user typed, so it wins over the ids.
  const byId = agent.name ? "" : ` AND ${idIn(agent.runIds ?? [])}`;
  const byName = agent.name ? `HAVING name = '${sqlString(agent.name)}'` : "";
  const start = `(toUnixTimestamp(createdAt) * 1000 + ${START_MS_EXPR})`;
  const rows = await tinybirdRows<Record<string, string | number>>(`
    SELECT runId, ${RUN_NAME} AS name, min(createdAt) AS startedAt, count() AS steps,
      min(${start}) AS startMs, max(${start} + latencyMs) AS endMs, countIf(${isModelCall}) AS modelSteps,
      countIf(${STEP_TYPE} IN ('tool', 'retrieval')) AS toolSteps, max(JSONExtractBool(metadata, 'implicitRoot')) AS bareCall
    FROM ${uniqueSpans(`${project} AND environment != 'sample' AND ${ownRuns}${byId}`)}
    GROUP BY runId ${byName} ORDER BY startMs DESC LIMIT 200`, LIMITS);
  const runs = rows.map((row) => ({
    runId: String(row.runId), name: String(row.name), startedAt: `${String(row.startedAt).replace(" ", "T")}Z`, steps: Number(row.steps),
    startMs: Number(row.startMs), endMs: Number(row.endMs), modelSteps: Number(row.modelSteps), toolSteps: Number(row.toolSteps), bareCall: Number(row.bareCall) === 1,
  }));
  // A tool that goes unrecorded shows within the first few model calls, so a long run is not read whole.
  const modelCalls = (runIds: string[]) => tinybirdRows<ModelCall>(`
    SELECT substring(input, 1, 200000) AS input, output, metadata
    FROM ${uniqueSpans(`${project} AND ${idIn(runIds)}`)}
    WHERE ${isModelCall} ORDER BY ${start} LIMIT 20`, LIMITS);
  let run = pickAgentRun(runs);
  if (!run) return null;
  // A chat title or a follow-up suggestion is a lone call too. A tool that ran between lone calls means the agent itself ran
  // again without its wrapper, so the newer calls are what the caller should hear about.
  const loneSince = run.bareCall ? [] : runs.filter((other) => other.bareCall && other.startMs >= run!.startMs).slice(0, 20);
  if (loneSince.length > 1 && ranATool(await modelCalls(loneSince.map((other) => other.runId)))) run = runs[0];
  const { runId, name, startedAt, steps, modelSteps, toolSteps, bareCall } = run;
  const endedAt = new Date(run.endMs).toISOString();
  const calls = toolSteps > 0 || modelSteps < 2 ? [] : await modelCalls([runId]);
  return { runId, name, startedAt, endedAt, steps, modelSteps, toolSteps, bareCall, missingTools: ranATool(calls) };
}

/** The newest run in the project from any agent, so the setup check can say what did arrive when the caller's own run did not. */
export async function newestOtherRun(projectId: string): Promise<{ name: string; startedAt: string } | null> {
  const ownRuns = SETUP_CHECK_PREFIXES.map((prefix) => `NOT startsWith(runId, '${sqlString(prefix)}')`).join(" AND ");
  const [row] = await tinybirdRows<{ name: string; startedAt: string }>(`
    SELECT ${RUN_NAME} AS name, min(createdAt) AS startedAt
    FROM spans WHERE projectId = '${sqlString(projectId)}' AND createdAt >= now() - INTERVAL 7 DAY AND environment != 'sample' AND ${ownRuns}
    GROUP BY runId ORDER BY startedAt DESC LIMIT 1`, LIMITS);
  return row ? { name: row.name, startedAt: `${row.startedAt.replace(" ", "T")}Z` } : null;
}
