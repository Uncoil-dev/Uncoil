import { createHash } from "node:crypto";
import { MAX_SPANS_PER_REQUEST } from "../plan-limits.ts";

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

/** Longest error text put on a step; the full result stays in the step's output. */
const ERROR_LIMIT = 300;
const FAILED_STATUS = /^(?:error|failed|failure)$/i;
const FAILED_TEXT = /^\W*(?:error|failed|failure|request failed)\b|\bno result returned\b|\bHTTP(?: status)?(?: code)? [45]\d\d\b|\bstatus code:? [45]\d\d\b/i;
const REFUSED_TEXT = /^\W*(?:sorry\W+)?(?:(?:I|we)\s+)?(?:could not|couldn['’]t|cannot|can['’]t|unable to)\b|\b(?:already (?:taken|booked)|no longer available|not available|unavailable)\b/i;
const WORKED_TEXT = /^\W*(?:ok|success|successfully|booked|confirmed|done)\b/i;
const READ_WORDS = new Set(["get", "check", "search", "find", "list", "lookup", "look", "fetch", "read", "query", "availability", "extract"]);
const CALL_CONTROL = new Set(["endcall", "dtmf", "pressdigit", "voicemail"]);
const DONE_CLAIM = /\b(?:you(?:['’]re| are)(?: all| now)* (?:booked|set|confirmed|scheduled|rescheduled)|(?:I|we)(?:['’]ve| have)(?: just| now)? (?:booked|scheduled|rescheduled|reserved|cancell?ed|sent)|(?:appointment|booking|reservation|table)(?: is|['’]s| has been)(?: now| all)? (?:booked|confirmed|scheduled|made|set|reserved|cancell?ed))\b/i;
const NOT_DONE = /\b(?:if|once|when|before|until|unless|after|not|isn['’]t|haven['’]t)\b[^.!?]*$/i;

function json(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

function filled(value: unknown) {
  return Array.isArray(value) ? value.length > 0 : value !== null && typeof value === "object" ? Object.keys(value).length > 0 : Boolean(value);
}

function saysFailed(body: Record<string, unknown>) {
  const code = Number(body.statusCode ?? body.status_code ?? body.status);
  return [body.success, body.ok, body.booked, body.confirmed].includes(false) || filled(body.error) || filled(body.errors)
    || code >= 400 && code < 600 || typeof body.status === "string" && FAILED_STATUS.test(body.status);
}

/** True for a tool that changes something for the caller (books, sends, transfers), judged by its name. */
export function isAction(tool: VoiceTool) {
  if (tool.readOnly) return false;
  const words = tool.name.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\d]+/u).filter(Boolean);
  return !CALL_CONTROL.has(words.join("")) && !READ_WORDS.has(words[0] ?? "") && !words.includes("availability");
}

/**
 * Why a tool failed, or undefined when nothing says it did. Booking endpoints often answer with status 200 and put the
 * failure in the body, which the platforms count as a success, so the result itself is read too.
 */
export function toolFailure(tool: VoiceTool): string | undefined {
  const text = tool.output?.trim();
  if (text === undefined) return undefined;
  const body = json(text);
  const inner = body && [body, body.result, body.data].filter((part): part is Record<string, unknown> => Boolean(part) && typeof part === "object" && !Array.isArray(part));
  const failedPart = inner?.find(saysFailed);
  const refused = !body && isAction(tool) && REFUSED_TEXT.test(text) && !WORKED_TEXT.test(text);
  if (tool.succeeded !== false && !failedPart && (body || !FAILED_TEXT.test(text)) && !refused) return undefined;
  const part = failedPart ?? body;
  const error = part?.error;
  const detail = [error && typeof error === "object" ? (error as { message?: unknown }).message : error, part?.message, part?.reason]
    .find((value) => typeof value === "string" && value.trim());
  return (typeof detail === "string" ? detail : text || "The tool failed without a message").slice(0, ERROR_LIMIT);
}

/** True when an agent turn tells the caller that something is booked, sent or cancelled. English only. */
export function claimsDone(text: string) {
  const match = DONE_CLAIM.exec(text);
  return Boolean(match) && !NOT_DONE.test(text.slice(0, match!.index));
}

type Outcome = { failed?: { name: string; reason: string; claimed: boolean; index: number }; claimedWithoutTool: boolean };

/**
 * What the caller was left with. An action whose last attempt failed fails the call, whatever the agent said and in
 * whatever language. An action without an answer counts only when the agent went on to say it was done.
 */
export function callOutcome(steps: VoiceStep[]): Outcome {
  const lastTry = new Map<string, number>();
  steps.forEach((step, index) => { if (step.kind === "tool" && isAction(step)) lastTry.set(step.name, index); });
  const claimedAfter = (index: number) => steps.slice(index + 1).some((step) => step.kind === "turn" && step.speaker === "agent" && claimsDone(step.text));
  const failures = [...lastTry.values()].flatMap((index) => {
    const tool = steps[index] as VoiceTool;
    const claimed = claimedAfter(index);
    const reason = toolFailure(tool) ?? (tool.output === undefined && claimed ? "no result came back before the call ended" : undefined);
    return reason ? [{ name: tool.name, reason, claimed, index }] : [];
  });
  return { failed: failures.find((failure) => failure.claimed) ?? failures[0], claimedWithoutTool: lastTry.size === 0 && claimedAfter(-1) };
}

const hash = (value: string, length: number) => createHash("sha256").update(value).digest("hex").slice(0, length);
const nano = (ms: number) => `${Math.round(ms)}000000`;
const attribute = (key: string, value: string | number | boolean) => ({ key, value: { stringValue: String(value) } });
const failure = (type: string, message: string) => ({
  status: { code: 2, message }, events: [{ name: "exception", attributes: [attribute("exception.type", type), attribute("exception.message", message)] }],
});

/**
 * The call as an OpenTelemetry export: one run named after the agent, a step per reply and per tool. Ids come from the
 * call id, so a call that is sent twice is stored once.
 */
export function callToOtlp(call: VoiceCall, client?: string) {
  const key = `${call.platform}:${call.id}`;
  const traceId = hash(key, 32);
  const rootId = hash(`${key}:root`, 16);
  const outcome = callOutcome(call.steps);
  const runId = attribute("ai.run.id", `${call.platform}_${call.id}`);
  const steps: Record<string, unknown>[] = [];
  const add = (name: string, startMs: number, endMs: number, attributes: ReturnType<typeof attribute>[], extra: object = {}) => {
    // Steps are listed by start time, and platforms give several steps the same one, so each starts at least 1 ms later.
    const start = Math.max(Math.round(startMs), lastStart + 1);
    lastStart = start;
    steps.push({ traceId, spanId: hash(`${key}:${steps.length}`, 16), parentSpanId: rootId, name, kind: 1, startTimeUnixNano: nano(start),
      endTimeUnixNano: nano(Math.max(start, endMs)), attributes: [runId, ...attributes], ...extra });
  };
  let lastStart = Math.round(call.startMs);
  let heard: VoiceTurn[] = [];
  const said = () => heard.map((turn) => turn.text).join("\n");

  for (const [index, step] of call.steps.entries()) {
    if (step.kind === "tool") {
      const claimed = outcome.failed?.index === index && outcome.failed.claimed;
      const cause = toolFailure(step) ?? (claimed ? outcome.failed?.reason : undefined);
      // The step's message is what error lists and alerts show, so it says when the caller was told otherwise.
      const reason = claimed ? `${cause?.replace(/\.$/, "")}. The agent told the caller it was done.` : cause;
      add(step.name, step.startMs, step.endMs, [attribute("openinference.span.kind", "TOOL"), attribute("tool.name", step.name), attribute("input.value", step.input),
        ...(step.output === undefined ? [attribute("tool.result", "none before the call ended")] : [attribute("output.value", step.output)])], reason ? failure("ToolFailed", reason) : {});
    } else if (step.speaker === "caller") {
      heard.push(step);
    } else {
      add("agent reply", step.startMs, step.endMs, [attribute("openinference.span.kind", "CHAIN"), attribute("input.value", said()), attribute("output.value", step.text)]);
      heard = [];
    }
  }
  if (heard.length) add("caller", heard[0].startMs, heard[heard.length - 1].endMs, [attribute("openinference.span.kind", "CHAIN"), attribute("input.value", said())]);

  const failed = outcome.failed;
  const error = call.platformError ? failure("CallFailed", call.platformError)
    : failed ? failure(failed.claimed ? "SaidDoneButFailed" : "ActionFailed",
      failed.claimed ? `The agent told the caller it was done, but ${failed.name} failed: ${failed.reason}` : `${failed.name} failed and never went through: ${failed.reason}`) : {};
  const turns = call.steps.filter((step): step is VoiceTurn => step.kind === "turn");
  const tags = [call.platform, ...(client ? [`client:${client}`] : []), ...(outcome.claimedWithoutTool ? ["said-done-no-tool"] : [])];
  const details = Object.entries({ call_id: call.id, ended_reason: call.endedReason, ...call.details }).flatMap(([name, value]) => value === undefined || value === "" ? [] : [attribute(`call.${name}`, value)]);
  const root = {
    traceId, spanId: rootId, name: call.agentName, kind: 1, startTimeUnixNano: nano(call.startMs), endTimeUnixNano: nano(Math.max(call.endMs, call.startMs)),
    attributes: [runId, attribute("openinference.span.kind", "AGENT"), attribute("uncoil.tags", tags.join(",")),
      attribute("input.value", turns.find((turn) => turn.speaker === "caller")?.text ?? ""),
      attribute("output.value", call.summary || turns.findLast((turn) => turn.speaker === "agent")?.text || ""),
      ...(call.costUsd === undefined ? [] : [attribute("gen_ai.usage.cost", call.costUsd)]), ...details],
    ...error,
  };
  // The end of a very long call matters most, and one export has a limit.
  return { resourceSpans: [{ scopeSpans: [{ scope: { name: `uncoil-${call.platform}` }, spans: [...steps.slice(-(MAX_SPANS_PER_REQUEST - 1)), root] }] }] };
}
