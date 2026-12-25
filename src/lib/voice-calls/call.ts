import { NEVER_WENT_THROUGH, TOLD_IT_WORKED } from "./call-ending.ts";
import { createHash } from "node:crypto";
import { MAX_SPANS_PER_REQUEST } from "../plan-limits.ts";
import { callOutcome, toolFailure } from "./verdict.ts";

/** One finished phone or web call, in the shape both voice platforms are read into. Times are Unix milliseconds. */
export type VoiceCall = {
  platform: "retell" | "vapi";
  id: string;
  agentName: string;
  startMs: number;
  endMs: number;
  endedReason: string;
  /** Set when the platform itself failed the call, for example because it could not be connected. */
  platformError?: string;
  costUsd?: number;
  summary?: string;
  steps: VoiceStep[];
  /** Set when the platform gave no time at all, so `startMs` and `endMs` are when the call was received. */
  untimed?: boolean;
  /** Small facts kept on the call, such as the direction or the response time. */
  details: Record<string, string | number | boolean | undefined>;
};
export type VoiceTurn = { kind: "turn"; speaker: "agent" | "caller"; text: string; startMs: number; endMs: number };
export type VoiceTool = {
  kind: "tool"; name: string; input: string; startMs: number; endMs: number;
  /** Missing when the call ended before the tool answered. */
  output?: string;
  /** What the platform itself says about the result, when it says anything. */
  succeeded?: boolean;
  /** Set for tools that only steer the call or read something, when the platform says so. */
  readOnly?: boolean;
};
export type VoiceStep = VoiceTurn | VoiceTool;

/** Platform fields hold text, but tool results and arguments sometimes arrive as an object or a number. */
export const asText = (value: unknown) => (typeof value === "string" ? value : value === undefined || value === null ? "" : JSON.stringify(value));

/** On the step and on the call the same words, so the run page opens on the step that failed. */
const callReason = (reason: string, claimed: boolean) => `${reason.replace(/\.$/, "")}. ${claimed ? TOLD_IT_WORKED : NEVER_WENT_THROUGH}`;

const hash = (value: string, length: number) => createHash("sha256").update(value).digest("hex").slice(0, length);
const nano = (ms: number) => `${Math.round(ms)}000000`;
const attribute = (key: string, value: string | number | boolean) => ({ key, value: { stringValue: String(value) } });
const failure = (type: string, message: string) => ({
  status: { code: 2, message }, events: [{ name: "exception", attributes: [attribute("exception.type", type), attribute("exception.message", message)] }],
});

/** Years 2001 to 2096. Outside it the platform sent seconds, or no time at all. */
const isTime = (ms: number) => ms > 1e12 && ms < 4e12;

/**
 * The call as an OpenTelemetry export: one run named after the agent, a step per reply and per tool. Ids come from the
 * call id, so a call that is sent twice is stored once.
 */
export function callToOtlp(call: VoiceCall, client?: string) {
  if (!isTime(call.startMs) || !isTime(call.endMs)) throw new RangeError("The call has no usable time");
  const key = `${call.platform}:${call.id}`;
  const traceId = hash(key, 32);
  const rootId = hash(`${key}:root`, 16);
  const outcome = callOutcome(call.steps);
  const runId = attribute("ai.run.id", `${call.platform}_${call.id}`);
  const steps: Record<string, unknown>[] = [];
  const add = (name: string, startMs: number, endMs: number, attributes: ReturnType<typeof attribute>[], extra: object = {}) => {
    // Steps are listed by start time, and platforms give several steps the same one, so each starts at least 1 ms later.
    const start = Math.max(isTime(startMs) ? Math.round(startMs) : 0, lastStart + 1);
    lastStart = start;
    steps.push({ traceId, spanId: hash(`${key}:${steps.length}`, 16), parentSpanId: rootId, name, kind: 1, startTimeUnixNano: nano(start),
      endTimeUnixNano: nano(isTime(endMs) ? Math.max(start, endMs) : start), attributes: [runId, ...attributes], ...extra });
  };
  let lastStart = Math.round(call.startMs);
  let heard: VoiceTurn[] = [];
  const said = () => heard.map((turn) => turn.text).join("\n");

  const addHeard = () => {
    if (heard.length) add("caller", heard[0].startMs, heard[heard.length - 1].endMs, [attribute("openinference.span.kind", "CHAIN"), attribute("input.value", said())]);
    heard = [];
  };

  for (const [index, step] of call.steps.entries()) {
    if (step.kind === "tool") {
      // What the caller asked for comes before the tool it led to.
      addHeard();
      const reason = outcome.failed?.index === index ? callReason(outcome.failed.reason, outcome.failed.claimed) : toolFailure(step);
      add(step.name, step.startMs, step.endMs, [attribute("openinference.span.kind", "TOOL"), attribute("tool.name", step.name), attribute("input.value", step.input),
        ...(step.output === undefined ? [attribute("tool.result", "none before the call ended")] : [attribute("output.value", step.output)])], reason ? failure("ToolFailed", reason) : {});
    } else if (step.speaker === "caller") {
      heard.push(step);
    } else {
      add("agent reply", step.startMs, step.endMs, [attribute("openinference.span.kind", "CHAIN"), attribute("input.value", said()), attribute("output.value", step.text)]);
      heard = [];
    }
  }
  addHeard();

  const failed = outcome.failed;
  const error = call.platformError ? failure("CallFailed", call.platformError)
    : failed ? failure(failed.claimed ? "SaidDoneButFailed" : "ActionFailed",
      `${failed.name} failed: ${callReason(failed.reason, failed.claimed)}`) : {};
  const turns = call.steps.filter((step): step is VoiceTurn => step.kind === "turn");
  // The platform writes its summary from the words alone, so after a failed booking it can say "booked".
  const saidAfter = failed && call.steps.slice(failed.index + 1).flatMap((step) => (step.kind === "turn" && step.speaker === "agent" ? [step.text] : [])).join("\n");
  const tags = [call.platform, ...(client ? [`client:${client}`] : []), ...(outcome.claimedWithoutTool ? ["said-done-no-tool"] : [])];
  const details = Object.entries({ call_id: call.id, ended_reason: call.endedReason, ...call.details, platform_summary: failed ? call.summary : undefined }).flatMap(([name, value]) => value === undefined || value === "" ? [] : [attribute(`call.${name}`, value)]);
  const root = {
    traceId, spanId: rootId, name: call.agentName, kind: 1, startTimeUnixNano: nano(call.startMs), endTimeUnixNano: nano(Math.max(call.endMs, call.startMs)),
    attributes: [runId, attribute("openinference.span.kind", "AGENT"), attribute("uncoil.tags", tags.join(",")),
      attribute("input.value", turns.find((turn) => turn.speaker === "caller")?.text ?? ""),
      attribute("output.value", saidAfter || (!failed && call.summary) || turns.findLast((turn) => turn.speaker === "agent")?.text || ""),
      ...(call.costUsd === undefined ? [] : [attribute("gen_ai.usage.cost", call.costUsd)]), ...details],
    ...error,
  };
  // The end of a very long call matters most, and one export has a limit.
  // One call is one session, so "Delete one person's data" finds a call by the id the platform shows for it.
  return { resourceSpans: [{ resource: { attributes: [attribute("session.id", call.id)] }, scopeSpans: [{ scope: { name: `uncoil-${call.platform}` }, spans: [...steps.slice(-(MAX_SPANS_PER_REQUEST - 1)), root] }] }] };
}
