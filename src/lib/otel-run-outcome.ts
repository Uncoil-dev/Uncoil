import { createHash } from "node:crypto";

type Attribute = { key: string; value?: { stringValue?: string } };
type Span = {
  traceId: string; spanId: string; parentSpanId?: string; startTimeUnixNano?: string | number; endTimeUnixNano?: string | number;
  attributes?: Attribute[]; status?: { code?: number; message?: string }; events?: { name: string; attributes?: Attribute[] }[];
};
type ResourceSpans<S extends Span> = { scopeSpans?: { spans?: S[] }[] };
type Agent = { parent: string; start: number; end: number; failed: boolean };
/**
 * What a trace did so far. `agents` has the agent steps that ended last. `answered` is the latest start of a model call that
 * worked, and `lastFailed` is the one that failed last. No text is kept, because an error can hold a secret.
 */
type Outcome = { agents: Agent[]; answered?: number; lastFailed?: { id: string; start: number; end: number } };

const OK_STATUS = 1;
const ERROR_STATUS = 2;
const MAX_AGENTS = 50;
const MODEL_OPERATIONS = new Set(["chat", "text_completion", "generate_content"]);
const AGENT_OPERATIONS = new Set(["invoke_agent", "invoke_workflow"]);
/** Somebody stopped the work, or it waits for a person. Neither is a failure. */
const STOPPED = /(?:^|\.)(?:CancelledError|AbortError|KeyboardInterrupt|GraphInterrupt)$|(?:^|: )context canceled$/;

const textOf = (attributes: Attribute[] | undefined, key: string) => attributes?.find((item) => item.key === key)?.value?.stringValue;
const timeOf = (value: string | number | undefined) => Number(value ?? 0) || 0;
/** Ids come from outside and are kept in Redis, so a long one is replaced by its hash. */
const short = (id: string) => (String(id).length <= 64 ? String(id) : createHash("sha256").update(String(id)).digest("hex"));

/** Only what a step says about itself counts: a plain HTTP request has the same span kind as a model call. */
function kindOf({ attributes }: Span): "model" | "agent" | undefined {
  const operation = textOf(attributes, "gen_ai.operation.name") ?? "";
  const openInference = textOf(attributes, "openinference.span.kind");
  const openLlmetry = textOf(attributes, "traceloop.span.kind");
  if (MODEL_OPERATIONS.has(operation) || openInference === "LLM") return "model";
  if (["chat", "completion"].includes(textOf(attributes, "llm.request.type") ?? "")) return "model";
  // Vercel AI SDK 5 and 6: one of these per try.
  if (/\.do(?:Generate|Stream)$/.test(textOf(attributes, "ai.operationId") ?? "")) return "model";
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
    if (kindOf(span) === "agent") {
      const agent = { parent: short(span.parentSpanId ?? ""), start, end, failed };
      agents.set(JSON.stringify(agent), agent);
    } else if (failed) {
      if (end >= (next.lastFailed?.end ?? 0)) next.lastFailed = { id: short(span.spanId), start, end };
    } else next.answered = Math.max(next.answered ?? 0, start);
  }
  next.agents = [...agents.values()].sort((a, b) => b.end - a.end).slice(0, MAX_AGENTS);
  return next;
}

/** Why the run failed though its outermost step does not say so, and the step behind it. Undefined when it got past its failures. */
function failureOf({ agents, answered, lastFailed }: Outcome): { reason: string; causeStepId?: string } | undefined {
  if (lastFailed && answered === undefined) return { reason: "Every model call in this run failed.", causeStepId: lastFailed.id };
  const failed = agents.filter((agent) => agent.failed).sort((a, b) => b.end - a.end || a.start - b.start)[0];
  if (!failed) return undefined;
  // A model call beside the agent, such as one that names the chat, says nothing about it. One after it took over.
  if (answered !== undefined && answered >= failed.end) return undefined;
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
 * failure. A step its sender marked as OK stays OK.
 *
 * A trace arrives in several exports, and a step is sent when it ends, so the outermost one comes last. `update` changes what
 * is stored about a trace and `read` gets it. When either one fails, the trace is left as it was sent: a model call that worked
 * could be in an export this one knows nothing about.
 */
export async function failDeadRuns<S extends Span, T extends ResourceSpans<S>>(
  resourceSpans: T[],
  skip: ReadonlySet<string>,
  store: { update: (traceId: string, change: (stored: string | null) => string) => Promise<void>; read: (traceIds: string[]) => Promise<(string | null)[]> },
): Promise<T[]> {
  const steps = new Map<string, Span[]>();
  const open = new Set<string>();
  const isOpen = (span: Span) => !span.parentSpanId && span.status?.code !== OK_STATUS && span.status?.code !== ERROR_STATUS;
  for (const span of resourceSpans.flatMap((resource) => (resource.scopeSpans ?? []).flatMap((scope) => scope.spans ?? []))) {
    if (skip.has(span.traceId)) continue;
    if (isOpen(span)) open.add(span.traceId);
    if (!kindOf(span)) continue;
    const list = steps.get(span.traceId);
    if (list) list.push(span);
    else steps.set(span.traceId, [span]);
  }
  const failures = new Map<string, NonNullable<ReturnType<typeof failureOf>>>();
  const decide = (traceId: string, outcome: Outcome) => {
    const failure = open.has(traceId) ? failureOf(outcome) : undefined;
    if (failure) failures.set(traceId, failure);
  };
  const stepless = [...open].filter((traceId) => !steps.has(traceId));
  const known = stepless.length > 0 ? store.read(stepless.map(short)).then((stored) => stepless.forEach((traceId, i) => decide(traceId, parse(stored[i] ?? null)))) : undefined;
  const updates = [...steps].map(async ([traceId, list]) => {
    let outcome: Outcome = { agents: [] };
    await store.update(short(traceId), (stored) => JSON.stringify(outcome = withSteps(parse(stored), list)));
    decide(traceId, outcome);
  });
  for (const result of await Promise.allSettled([known, ...updates])) {
    if (result.status === "rejected") console.error("A run was only read by the status of its outermost step:", result.reason);
  }
  if (failures.size === 0) return resourceSpans;
  const fail = (span: S): S => {
    const failure = isOpen(span) ? failures.get(span.traceId) : undefined;
    if (!failure) return span;
    const exception = { name: "exception", attributes: [{ key: "exception.type", value: { stringValue: "run_failed" } }] };
    const attributes = [...(span.attributes ?? []), ...(failure.causeStepId ? [{ key: "causeStepId", value: { stringValue: failure.causeStepId } }] : [])];
    return { ...span, attributes, status: { code: ERROR_STATUS, message: failure.reason }, events: [...(Array.isArray(span.events) ? span.events : []), exception] };
  };
  return resourceSpans.map((resource) => ({ ...resource, scopeSpans: resource.scopeSpans?.map((scope) => ({ ...scope, spans: scope.spans?.map(fail) })) }));
}
