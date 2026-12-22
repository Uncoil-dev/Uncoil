/** What one model step says about the call it reports. */
export type CallReport = {
  spanId: string; parentSpanId: string; scope: string; responseId: string; models: string[];
  startMs: number; endMs: number; tokens: string;
  /** 0 when the price is unknown, 1 for a list price, 2 for a cost the sender or the project gave. */
  priced: number; hasText: boolean;
};

type Member = Pick<CallReport, "spanId" | "parentSpanId" | "scope" | "responseId" | "models" | "startMs" | "endMs">;
/** One model call with every step that reported it. `tokensOn` and `costOn` are the steps that count, or empty. */
type Call = { tokens: string; tokensOn: string; costOn: string; members: Member[] };

/** Calls of one trace that are remembered between exports. The second report follows the first closely. */
const MAX_CALLS = 500;

/**
 * How surely two steps report the same call: lower is surer, and undefined means they are two calls.
 * 1. The same response id.
 * 2. One sits directly inside the other, and at least one has no response id.
 * 3. They sit side by side for the same model, and the one with a response id ran within the time of the one without.
 *    LangChain sends no response id for a streamed call, while the model client under it does.
 */
function distance(a: Member, b: Member): number | undefined {
  if (a.responseId && b.responseId) return a.responseId === b.responseId ? 0 : undefined;
  if (a.parentSpanId === b.spanId || b.parentSpanId === a.spanId) return 1;
  if (!a.responseId === !b.responseId || !a.parentSpanId || a.parentSpanId !== b.parentSpanId) return undefined;
  const [client, framework] = a.responseId ? [a, b] : [b, a];
  if (client.startMs < framework.startMs || client.endMs > framework.endMs) return undefined;
  if (!client.models.some((model) => framework.models.includes(model))) return undefined;
  return 2 + (client.startMs - framework.startMs) + (framework.endMs - client.endMs);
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
 * Steps only match when they come from different instrumentations and report the same token counts, and one call takes
 * at most one step of each instrumentation, so calls that merely look alike are all counted.
 */
export function countCallsOnce(state: string | null, reports: CallReport[]) {
  const calls = parse(state);
  const verdicts = new Map<string, { tokens: boolean; cost: boolean }>();
  const rank = (report: CallReport) => report.priced * 2 + Number(report.hasText);
  for (const report of [...reports].sort((a, b) => rank(b) - rank(a))) {
    const { spanId, parentSpanId, scope, responseId, models, startMs, endMs, tokens, priced } = report;
    const member: Member = { spanId, parentSpanId, scope, responseId, models, startMs, endMs };
    let call = calls.find((known) => known.members.some((other) => other.spanId === spanId));
    if (!call) {
      let nearest = Infinity;
      for (const known of calls) {
        if (known.tokens !== tokens || known.members.some((other) => other.scope === scope)) continue;
        const near = Math.min(...known.members.map((other) => distance(member, other) ?? Infinity));
        if (near < nearest) [call, nearest] = [known, near];
      }
      if (!call) calls.push(call = { tokens, tokensOn: "", costOn: "", members: [] });
      call.members.push(member);
      call.tokensOn ||= spanId;
      // The first report may not know the price, so the cost can come from a later one.
      if (priced) call.costOn ||= spanId;
    }
    verdicts.set(spanId, { tokens: call.tokensOn === spanId, cost: call.costOn === spanId });
  }
  return { state: JSON.stringify(calls.slice(-MAX_CALLS)), verdicts };
}

/** Forgets steps that could not be stored, so the call is counted on the next report or on the retry. */
export function forgetSteps(state: string | null, spanIds: Set<string>) {
  const calls = parse(state).map((call) => ({
    ...call,
    tokensOn: spanIds.has(call.tokensOn) ? "" : call.tokensOn,
    costOn: spanIds.has(call.costOn) ? "" : call.costOn,
    members: call.members.filter((member) => !spanIds.has(member.spanId)),
  }));
  return JSON.stringify(calls.filter((call) => call.members.length > 0));
}
