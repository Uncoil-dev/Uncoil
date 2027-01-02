import { createHash } from "node:crypto";

type Attribute = { key: string; value?: { stringValue?: string } };
type Span = {
  traceId: string; spanId: string; parentSpanId?: string; startTimeUnixNano?: string | number; endTimeUnixNano?: string | number;
  attributes?: Attribute[]; status?: { code?: number; message?: string }; events?: { name: string; attributes?: Attribute[] }[];
};
type ResourceSpans<S extends Span> = { scopeSpans?: { scope?: { name?: string }; spans?: S[] }[] };
type Agent = { parent: string; start: number; end: number; failed: boolean };
/**
 * What a trace did so far. `agents` has the agent steps that ended last. `answered` is the latest start of a model call that
 * worked, and `lastFailed` is the one that failed last. `toolEnd` is the latest end of a tool call that
 * worked. No text is kept, because an error can hold a secret.
 */
type Outcome = { agents: Agent[]; answered?: number; lastFailed?: { id: string; start: number; end: number }; toolEnd?: number };

const OK_STATUS = 1;
const ERROR_STATUS = 2;
const MAX_AGENTS = 50;
/** The last two are LiteLLM's own names. */
const MODEL_OPERATIONS = new Set(["chat", "text_completion", "generate_content", "completion", "acompletion"]);
const AGENT_OPERATIONS = new Set(["invoke_agent", "invoke_workflow"]);
/** Somebody stopped the work, or it waits for a person. Neither is a failure. */
const STOPPED = /(?:^|\.)(?:CancelledError|AbortError|APIUserAbortError|KeyboardInterrupt|GraphInterrupt|NodeInterrupt)$|(?:^|: )(?:context canceled|Request was aborted\.?|This operation was aborted)$/;

/** These mark the outermost step as OK whenever the graph returned, also when a node caught the error of its model. */
const MARKS_OK_ITSELF = new Set(["openinference.instrumentation.langchain", "@arizeai/openinference-instrumentation-langchain"]);

const textOf = (attributes: Attribute[] | undefined, key: string) => attributes?.find((item) => item.key === key)?.value?.stringValue;
const timeOf = (value: string | number | undefined) => Number(value ?? 0) || 0;
/** Ids come from outside and are kept in Redis, so a long one is replaced by its hash. */
const short = (id: string) => (String(id).length <= 64 ? String(id) : createHash("sha256").update(String(id)).digest("hex"));

/** Only what a step says about itself counts: a plain HTTP request has the same span kind as a model call. */
function kindOf({ attributes }: Span): "model" | "agent" | "tool" | undefined {
  const operation = textOf(attributes, "gen_ai.operation.name") ?? "";
  const openInference = textOf(attributes, "openinference.span.kind");
  const openLlmetry = textOf(attributes, "traceloop.span.kind");
  if (MODEL_OPERATIONS.has(operation) || openInference === "LLM") return "model";
  if (["chat", "completion"].includes(textOf(attributes, "llm.request.type") ?? "")) return "model";
  // Vercel AI SDK 5 and 6: one of these per try.
  if (/\.do(?:Generate|Stream)$/.test(textOf(attributes, "ai.operationId") ?? "")) return "model";
  // A search that worked after the model died gave the run something to answer with, like a tool.
  if (operation === "execute_tool" || openInference === "TOOL" || openInference === "RETRIEVER" || openLlmetry === "tool") return "tool";
  return AGENT_OPERATIONS.has(operation) || openInference === "AGENT" || openLlmetry === "agent" || openLlmetry === "workflow" ? "agent" : undefined;
}

const wasStopped = (span: Span) => [
  span.status?.message,
  ...(Array.isArray(span.events) ? span.events : []).flatMap(({ attributes }) => [textOf(attributes, "exception.type"), textOf(attributes, "exception.message")]),
].some((text) => typeof text === "string" && STOPPED.test(text));

function parse(stored: string | null): Outcome {
  try {
    const parsed = JSON.parse(stored ?? "null") as Outcome | null;
    if (Array.isArray(parsed?.agents)) return parsed;
  } catch { /* Read as nothing known. */ }
  return { agents: [] };
}

/** Adds the steps of one export. The same export again changes nothing. */
function withSteps(before: Outcome, steps: Span[]): Outcome {
  const next: Outcome = { ...before };
  const agents = new Map(before.agents.map((agent) => [JSON.stringify(agent), agent]));
  for (const span of steps) {
    const failed = span.status?.code === ERROR_STATUS;
    if (failed && wasStopped(span)) continue;
    const start = timeOf(span.startTimeUnixNano);
    const end = timeOf(span.endTimeUnixNano);
    const kind = kindOf(span);
    if (kind === "tool") {
      if (!failed) next.toolEnd = Math.max(next.toolEnd ?? 0, end);
    } else if (kind === "agent") {
      const agent = { parent: short(span.parentSpanId ?? ""), start, end, failed };
      agents.set(JSON.stringify(agent), agent);
    } else if (failed) {
      if (end >= (next.lastFailed?.end ?? 0)) next.lastFailed = { id: short(span.spanId), start, end };
    } else next.answered = Math.max(next.answered ?? 0, start);
  }
  next.agents = [...agents.values()].sort((a, b) => b.end - a.end).slice(0, MAX_AGENTS);
  return next;
}

/** An OK from a tracer says little, but it takes a run where no model answered and no tool worked after that to go against it. */
const deadBehindOk = ({ answered, lastFailed, toolEnd = 0 }: Outcome) => lastFailed !== undefined && answered === undefined && toolEnd < lastFailed.end;

/** Why the run failed though its outermost step does not say so, and the step behind it. Undefined when it got past its failures. */
function failureOf({ agents, answered, lastFailed, toolEnd }: Outcome): { reason: string; causeStepId?: string } | undefined {
  if (lastFailed && answered === undefined) return { reason: "Every model call in this run failed.", causeStepId: lastFailed.id };
  const failed = agents.filter((agent) => agent.failed).sort((a, b) => b.end - a.end || a.start - b.start)[0];
  if (!failed) return undefined;
  // A model call beside the agent, such as one that names the chat, says nothing about it. One after it took over.
  if (answered !== undefined && answered >= failed.end) return undefined;
  // A tool that worked and ended later: the loop around the agent went on, or the agent was inside the tool, which handled it.
  if (toolEnd !== undefined && toolEnd >= failed.end) return undefined;
  // An agent that worked takes over when it ends later, and so does one that ran beside the failed one under the same step.
  const tookOver = agents.some((agent) => !agent.failed && (agent.end >= failed.end || (agent.parent === failed.parent && agent.end > failed.start)));
  if (tookOver) return undefined;
  // Without an answer after it, the failed model call is what ended the agent. Otherwise the run page looks for the step itself.
  const diedOnModel = lastFailed && lastFailed.start >= failed.start && lastFailed.end <= failed.end && (answered ?? 0) < lastFailed.start;
  return { reason: "The agent in this run failed.", causeStepId: diedOnModel ? lastFailed.id : undefined };
}

/**
 * Some tracers mark the agent or the model call as failed and leave the outermost step without a status, and so does an app
 * that catches the error of its agent inside a step of its own. This fails that outermost step, unless the run got past the
 * failure. A step its sender marked as OK stays OK, except when a tracer that marks every returned graph did it.
 *
 * A trace arrives in several exports, and a step is sent when it ends, so the outermost one comes last. `update` changes what
 * is stored about a trace and `read` gets it. When either one fails, the outermost steps of this export are left as they were
 * sent: a model call that worked could be in an export this one knows nothing about.
 *
 * `failedBy` on the outermost step is the id of the model call that ended the run, when one did.
 */
export async function failDeadRuns<S extends Span & { failedBy?: string }, T extends ResourceSpans<S>>(
  resourceSpans: T[],
  skip: ReadonlySet<string>,
  store: { update: (traceId: string, change: (stored: string | null) => string) => Promise<void>; read: (traceIds: string[]) => Promise<(string | null)[]> },
): Promise<T[]> {
  const steps = new Map<string, Span[]>();
  const open = new Set<string>();
  const isOpen = (span: Span, scope?: string) => !span.parentSpanId && span.status?.code !== ERROR_STATUS
    && (span.status?.code !== OK_STATUS || MARKS_OK_ITSELF.has(scope ?? ""));
  for (const { span, scope } of resourceSpans.flatMap((resource) => (resource.scopeSpans ?? []).flatMap(({ scope, spans }) => (spans ?? []).map((span) => ({ span, scope: scope?.name }))))) {
    if (skip.has(span.traceId)) continue;
    if (isOpen(span, scope)) open.add(span.traceId);
    if (!kindOf(span)) continue;
    const list = steps.get(span.traceId);
    if (list) list.push(span);
    else steps.set(span.traceId, [span]);
  }
  const failures = new Map<string, NonNullable<ReturnType<typeof failureOf>> & { behindOk: boolean }>();
  const decide = (traceId: string, outcome: Outcome) => {
    const failure = open.has(traceId) ? failureOf(outcome) : undefined;
    if (failure) failures.set(traceId, { ...failure, behindOk: deadBehindOk(outcome) });
  };
  const stepless = [...open].filter((traceId) => !steps.has(traceId));
  const known = stepless.length > 0 ? store.read(stepless.map(short)).then((stored) => stepless.forEach((traceId, i) => decide(traceId, parse(stored[i] ?? null)))) : undefined;
  const updates = [...steps].map(async ([traceId, list]) => {
    let outcome: Outcome = { agents: [] };
    await store.update(short(traceId), (stored) => JSON.stringify(outcome = withSteps(parse(stored), list)));
    decide(traceId, outcome);
  });
  const missed = (await Promise.allSettled([known, ...updates])).filter((result) => result.status === "rejected");
  if (missed.length > 0) console.error(`${missed.length} runs were only read by the status of their outermost step:`, missed[0].reason);
  if (failures.size === 0) return resourceSpans;
  const fail = (span: S, scope?: string): S => {
    const failure = isOpen(span, scope) ? failures.get(span.traceId) : undefined;
    if (!failure || (span.status?.code === OK_STATUS && !failure.behindOk)) return span;
    const exception = { name: "exception", attributes: [{ key: "exception.type", value: { stringValue: "run_failed" } }] };
    // First in the list, because the first exception names the error and the step can hold one its app caught.
    return { ...span, failedBy: failure.causeStepId, status: { code: ERROR_STATUS, message: failure.reason }, events: [exception, ...(Array.isArray(span.events) ? span.events : [])] };
  };
  return resourceSpans.map((resource) => ({ ...resource, scopeSpans: resource.scopeSpans?.map((scope) => ({ ...scope, spans: scope.spans?.map((span) => fail(span, scope.scope?.name)) })) }));
}
