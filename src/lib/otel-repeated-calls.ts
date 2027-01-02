/** What one model step says about the call it reports. */
export type CallReport = {
  spanId: string; parentSpanId: string; scope: string; responseId: string; models: string[];
  startMs: number; endMs: number; tokens: string;
  /** 0 when the price is unknown, 1 for a list price, 2 for a cost the sender or the project gave. */
  priced: number; hasText: boolean;
};

type Member = Pick<CallReport, "spanId" | "parentSpanId" | "scope" | "responseId" | "models" | "startMs" | "endMs"> & {
  priced: boolean;
  /** Whether this step was stored with the tokens or the cost of a call. */
  countsTokens: boolean; countsCost: boolean;
};
/** One model call with every step that reported it. */
type Call = { tokens: string; members: Member[] };

/** Calls of one trace that are remembered between exports. The second report follows the first closely. */
const MAX_CALLS = 500;

/**
 * How surely two steps report the same call: lower is surer, and undefined means they are two calls.
 * 1. The same response id.
 * 2. One sits directly inside the other, and at least one has no response id.
 * 3. They sit side by side for the same model, at least one has no response id, and one ran within the time of the other.
 *    LangChain starts no step around the model client, and its tracer or the client's often leaves the id out.
 */
function distance(a: Member, b: Member): number | undefined {
  if (a.responseId && b.responseId) return a.responseId === b.responseId ? 0 : undefined;
  if (a.parentSpanId === b.spanId || b.parentSpanId === a.spanId) return 1;
  if (!a.parentSpanId || a.parentSpanId !== b.parentSpanId || !a.models.some((model) => b.models.includes(model))) return undefined;
  const [outer, inner] = a.startMs <= b.startMs && a.endMs >= b.endMs ? [a, b] : [b, a];
  if (inner.startMs < outer.startMs || inner.endMs > outer.endMs) return undefined;
  return BY_TIME + (inner.startMs - outer.startMs) + (outer.endMs - inner.endMs);
}

/** Distances from here on come from the time of side by side steps, which is a guess when calls run in parallel. */
const BY_TIME = 2;

const nearest = (step: Member, call: Call) => Math.min(...call.members.map((other) => distance(step, other) ?? Infinity));

/**
 * Finds the call of a step by time. When its only fitting calls are taken, steps paired by time before move to
 * another fitting call if there is one, so a wrong early pair does not leave a later step without its partner.
 */
function pairByTime(step: Member, calls: Call[], tried: Set<Call>): Call | undefined {
  const fitting = calls.map((call) => ({ call, near: nearest(step, call) }))
    .filter(({ near }) => near >= BY_TIME && near < Infinity).sort((a, b) => a.near - b.near);
  const free = fitting.find(({ call }) => !tried.has(call) && !call.members.some((other) => other.scope === step.scope));
  if (free) return free.call;
  for (const { call } of fitting) {
    if (tried.has(call)) continue;
    tried.add(call);
    const taken = call.members.filter((other) => other.scope === step.scope);
    const rest = { ...call, members: call.members.filter((other) => other.scope !== step.scope) };
    if (taken.length !== 1 || nearest(step, rest) < BY_TIME || nearest(step, rest) === Infinity || nearest(taken[0], rest) < BY_TIME) continue;
    const next = pairByTime(taken[0], calls, tried);
    if (!next) continue;
    call.members = rest.members;
    next.members.push(taken[0]);
    return call;
  }
}

function parse(state: string | null): Call[] {
  try {
    const calls: unknown = JSON.parse(state ?? "[]");
    return Array.isArray(calls) ? calls : [];
  } catch {
    return [];
  }
}

/**
 * A framework and the model client under it can both report the same call, each through its own instrumentation.
 * This says which of the steps count, so a call adds up once also when its reports come in different exports.
 *
 * `state` is what earlier exports of this trace left behind. A step that was looked at before gets the same answer.
 * Steps only match when they come from different instrumentations, and one call takes at most one step of each
 * instrumentation. Without a shared response id they must also report the same token counts, so calls that merely look
 * alike are all counted. With one, the counts may differ: OpenLLMetry adds a token to a streamed Anthropic call. The report
 * counted first stays counted, since an earlier export is already stored and the larger count is not the surer one.
 */
export function countCallsOnce(state: string | null, reports: CallReport[]) {
  const calls = parse(state);
  const verdicts = new Map<string, { tokens: boolean; cost: boolean; hasStepInside: boolean }>();
  const rank = (report: CallReport) => report.priced * 2 + Number(report.hasText);
  for (const report of [...reports].sort((a, b) => rank(b) - rank(a))) {
    const { tokens, priced, spanId, parentSpanId, scope, responseId, models, startMs, endMs } = report;
    let member = calls.flatMap((call) => call.members).find((known) => known.spanId === spanId);
    if (!member) {
      member = { spanId, parentSpanId, scope, responseId, models, startMs, endMs, priced: priced > 0, countsTokens: false, countsCost: false };
      const step = member;
      const alike = calls.filter((call) => call.tokens === tokens);
      const sameId = calls.filter((known) => responseId && known.members.some((other) => other.responseId === responseId)
        && !known.members.some((other) => other.scope === step.scope));
      const call = sameId.find((known) => known.tokens === tokens) ?? sameId[0]
        ?? alike.find((known) => nearest(step, known) < BY_TIME && !known.members.some((other) => other.scope === step.scope))
        ?? pairByTime(step, alike, new Set());
      if (call) call.members.push(step);
      else calls.push({ tokens, members: [step] });

      // Steps can be paired again later, so what counts is compared over all calls with this usage and model.
      const home = calls.find((known) => known.members.includes(step))!;
      const names = new Set(home.members.flatMap((other) => other.models));
      const group = calls.filter((known) => known === home || (known.tokens === home.tokens && known.members.some((other) => other.models.some((model) => names.has(model)))));
      const members = group.flatMap((known) => known.members);
      step.countsTokens = members.filter((other) => other.countsTokens).length < group.length;
      // The first report may not know the price, so the cost can come from a later one.
      step.countsCost = step.priced && members.filter((other) => other.countsCost).length < group.filter((known) => known.members.some((other) => other.priced)).length;
    }
    verdicts.set(spanId, { tokens: member.countsTokens, cost: member.countsCost, hasStepInside: false });
  }
  for (const { parentSpanId } of calls.flatMap((call) => call.members)) {
    const outer = verdicts.get(parentSpanId);
    if (outer) outer.hasStepInside = true;
  }
  return { state: JSON.stringify(calls.slice(-MAX_CALLS)), verdicts };
}

/** Forgets steps that could not be stored, so the call is counted on the next report or on the retry. */
export function forgetSteps(state: string | null, spanIds: Set<string>) {
  let calls = parse(state);
  for (const call of calls) call.members = call.members.filter((member) => !spanIds.has(member.spanId));
  calls = calls.filter((call) => call.members.length > 0);
  // A step that lost its partner may fit another step that is still alone.
  for (const call of [...calls]) {
    if (call.members.length !== 1) continue;
    const other = pairByTime(call.members[0], calls.filter((known) => known !== call && known.tokens === call.tokens), new Set());
    if (!other) continue;
    other.members.push(...call.members);
    calls = calls.filter((known) => known !== call);
  }
  return JSON.stringify(calls);
}
