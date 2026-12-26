import type { VoiceStep, VoiceTool } from "./call.ts";

/** Longest error text put on a step; the full result stays in the step's output. */
const ERROR_LIMIT = 300;

// ─── What a tool does, judged by its name ─────────────────────────

const READ_WORDS = new Set("get check search find list lookup look fetch read query extract verify validate retrieve is has calculate knowledge faq answer question status availability available".split(" "));
const ACTION_WORDS = new Set(("book booking schedule reschedule reserve reservation appointment cancel create add make place set update change modify move save take leave log submit register "
  + "send sms email text message notify confirm transfer order pay payment charge refund delete remove bestill buchen reservar agendar").split(" "));
/** Read words that settle it wherever they stand, as in "customer_lookup" or "calendar_availability". */
const READ_ANYWHERE = new Set(["lookup", "availability", "available", "status", "knowledge", "faq"]);

const wordsOf = (name: string) => name.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\d]+/u).filter(Boolean);

/** `read` only looks something up, `action` changes something for the caller, `unknown` has a name that says neither. */
export function toolKind(tool: VoiceTool): "read" | "action" | "unknown" {
  const words = wordsOf(tool.name);
  if (tool.readOnly || words.some((word) => READ_ANYWHERE.has(word))) return "read";
  // "check_and_book" does both, so what follows "and" decides.
  const after = words.slice(words.lastIndexOf("and") + 1);
  const first = after.find((word) => READ_WORDS.has(word) || ACTION_WORDS.has(word));
  return first === undefined ? "unknown" : READ_WORDS.has(first) ? "read" : "action";
}

type Kind = "cancel" | "send" | "book" | "any";
const KIND_WORDS: [Kind, Set<string>][] = [
  ["cancel", new Set(["cancel", "delete", "remove"])],
  ["send", new Set(["send", "sms", "email", "text", "message", "notify"])],
  ["book", new Set("book booking schedule reschedule reserve reservation appointment event calendar order bestill buchen reservar agendar".split(" "))],
];

/** What an action is about, so that "I've sent the text" is not held against a failed booking. */
function actionKind(name: string): Kind {
  const words = wordsOf(name);
  return KIND_WORDS.find(([, known]) => words.some((word) => known.has(word)))?.[0] ?? "any";
}

// ─── Whether a tool worked, judged by its result ──────────────────

const FAILED_STATUS = /^(?:error|fail|failed|failure)$/i;
const REFUSED_STATUS = /^(?:unavailable|rejected|declined|conflict|not[_ ](?:available|found|booked|possible|confirmed|created|allowed|accepted|scheduled|reserved|sent|completed))$/i;
const EMPTY_ERROR = /^(?:none|null|no|no errors?|false|n\/a|ok|success|0)?$/i;
const FAILED_TEXT = /^\W*(?:error|failed|failure|request failed|internal server error|bad gateway|service unavailable|request timed out|(?:an |there was an )error (?:occurred|\w+ing)|[45]\d\d (?:not found|bad request|unauthorized|forbidden|conflict|internal))\b|\bno result returned\b|\bHTTP(?: status)?(?: code)? [45]\d\d\b|\bstatus code:? [45]\d\d\b/i;
const REFUSED_TEXT = new RegExp([
  String.raw`^\W*(?:sorry\W+)?(?:(?:I|we)\s+)?(?:could not|couldn't|cannot|can't|unable to)\b`,
  String.raw`\b(?:(?:already|already been) (?:taken|booked)|fully booked|no longer available|not available|(?:is|was|are)n't available|unavailable)\b`,
  String.raw`\b(?:slot|time|table|spot)(?: (?:is|was|has been))? (?:taken|booked(?! (?:for|under|in)\b))\b`,
  String.raw`\bno (?:available |free |open )?(?:slots?|times?|tables?|appointments?|bookings?)\b(?! (?:needed|required|requested|conflicts?))|^\W*not (?:found|booked|created|possible|available)\b`,
  String.raw`\b(?:booking|appointment|reservation|request|transfer|message|sms|email|payment|cancellation)\b[^.!?]{0,40}\b(?:failed|could not be|couldn't be|was not|wasn't|not (?:created|booked|made|sent|found)|did(?:n't| not) go through)\b`,
  String.raw`\b(?:no (?:new )?(?:appointments?|bookings?|reservations?|slots?|events?|orders?|meetings?|visits?|consultations?|lessons?|tables?)|nothing) (?:was|were|has been|got) (?:booked|scheduled|created|made|sent|reserved)\b`,
].join("|"), "i");
/** "Not booked", "already booked" and "that slot is booked" hold a success word without meaning success. */
const NO_SUCCESS = /(?:\b(?:not|never|cannot|unable to|already|fully|double|without)|n't)(?: be| been)?(?: successfully)? \w+|\b(?:that|this|the|requested) (?:slot|time|table|spot)(?: (?:is|was|has been))? booked(?! (?:for|under|in)\b)|\b(?:no \w+|nothing) (?:was|were|has been|got) \w+|\bbooked by\b/gi;
const WORKED_TEXT = /\b(?:ok|success|successful|successfully|booked|rebooked|scheduled|rescheduled|reserved|confirmed|saved|created|sent|updated|cancelled|canceled|made|added|placed|captured|accepted|done)\b/i;

const isFalse = (value: unknown) => value === false || value === 0 || typeof value === "string" && /^(?:false|no)$/i.test(value.trim());
const isTrue = (value: unknown) => value === true || value === 1 || typeof value === "string" && /^(?:true|yes)$/i.test(value.trim());

/** "None", "n/a", "-" and the like, in any script. Only the start is read, because the text can be megabytes long. */
const noError = (text: string) => EMPTY_ERROR.test(text.trim().slice(0, 100).replace(/[^\p{L}\p{N}/]+/gu, " ").trim());

/** An error field that holds an error, and not "none", an empty list or a message that says success. */
function filled(value: unknown, depth = 0): boolean {
  if (depth > 20) return true;
  if (Array.isArray(value)) return value.some((item) => filled(item, depth + 1));
  if (value !== null && typeof value === "object" && "message" in value) return filled(value.message, depth + 1);
  if (value !== null && typeof value === "object") return Object.values(value).some((item) => filled(item, depth + 1));
  return typeof value === "string" ? !noError(value) : Boolean(value);
}

/** The result's own objects: the body, one level inside it, and each entry of a list. */
function partsOf(text: string): Record<string, unknown>[] | undefined {
  const parse = (json: string): unknown => { try { return JSON.parse(json); } catch { return undefined; } };
  const value = parse(text);
  // Some servers put the real answer inside as text that is JSON again.
  const read = (item: unknown) => (typeof item === "string" && /^\s*[{[]/.test(item) ? parse(item) : item);
  const objects = (item: unknown) => [read(item)].flat().filter((part): part is Record<string, unknown> => part !== null && typeof part === "object" && !Array.isArray(part));
  const top = objects(value);
  return value !== null && typeof value === "object" ? [...top, ...top.flatMap((part) => [part.result, part.data, part.body, part.output].flatMap(objects))] : undefined;
}

/** Answers and turns are a few sentences; anything longer is cut before it is searched. */
const TEXT_LIMIT = 5000;
/** The patterns are written with a straight apostrophe. */
const straight = (text: string) => text.replaceAll("’", "'");

function textFailed(raw: string, action: boolean) {
  const text = straight(raw.slice(0, TEXT_LIMIT));
  return FAILED_TEXT.test(text) || action && REFUSED_TEXT.test(text) && !WORKED_TEXT.test(text.replace(NO_SUCCESS, " "));
}

/** True when the object says no, false when it says yes, undefined when it says neither. */
function partFailed(part: Record<string, unknown>, action: boolean): boolean | undefined {
  if ([part.success, part.ok, part.booked].some(isFalse)) return true;
  if ([part.success, part.ok, part.booked].some(isTrue)) return false;
  const status = typeof part.status === "string" ? part.status : "";
  const code = Number(part.statusCode ?? part.status_code ?? part.status);
  if (filled(part.error) || filled(part.errors) || filled(part.errorMessage) || isTrue(part.isError) || FAILED_STATUS.test(status) || action && REFUSED_STATUS.test(status)) return true;
  if (WORKED_TEXT.test(status) || /^pending/i.test(status)) return false;
  const isFailedCode = (value: number) => value >= 400 && value < 600;
  if (isFailedCode(code) || action && isFalse(part.confirmed)) return true;
  const texts = [part.message, part.result, part.output, part.detail].filter((value): value is string => typeof value === "string");
  // "code" can also be a confirmation or an area code, so it is a status only beside a message that doesn't say it worked.
  const saysWorked = (value: string) => WORKED_TEXT.test(straight(value.slice(0, TEXT_LIMIT)).replace(NO_SUCCESS, " "));
  if (isFailedCode(Number(part.code)) && texts.length > 0 && !texts.some(saysWorked)) return true;
  return texts.some((value) => textFailed(value, action)) || undefined;
}

/**
 * Why a tool failed, or undefined when nothing says it did. Booking endpoints often answer with status 200 and put the
 * failure in the body, which the platforms count as a success, so the result itself is read too.
 */
export function toolFailure(tool: VoiceTool): string | undefined {
  const text = tool.output?.trim();
  if (text === undefined) return undefined;
  const action = toolKind(tool) === "action";
  const parts = partsOf(text);
  // A body that says yes at the top settles it, unless something inside says no in so many words.
  const says = parts?.map((part) => partFailed(part, action));
  const failedPart = says?.[0] === false ? parts?.slice(1).find((part) => [part.success, part.ok, part.booked].some(isFalse)) : parts?.find((_, index) => says?.[index]);
  if (tool.succeeded !== false && !failedPart && (parts || !textFailed(text, action))) return undefined;
  const part = failedPart ?? parts?.[0];
  const error = part?.error;
  const detail = [error && typeof error === "object" ? (error as { message?: unknown }).message : error, part?.errorMessage, part?.message, part?.reason, part?.result, part?.detail]
    .find((value) => typeof value === "string" && !noError(value));
  return (typeof detail === "string" ? detail : text || "The tool failed without a message").slice(0, ERROR_LIMIT);
}

// ─── What the agent told the caller ───────────────────────────────

const DONE = String.raw`(?:booked|confirmed|scheduled|rescheduled|reserved|made|set|cancelled|canceled|sent)`;
const FILLER = String.raw`(?: (?:all|now|just|both|already|also|successfully|officially))*`;
const DONE_CLAIM = new RegExp([
  String.raw`\byou(?:'re| are)${FILLER} (?:booked|set|confirmed|scheduled|rescheduled)\b`,
  String.raw`\b(?:I|we)(?:'ve| have)${FILLER} (?:booked|scheduled|rescheduled|reserved|cancelled|canceled|sent)\b`,
  String.raw`\b(?:I|we)(?:'ve| have) got you${FILLER} (?:booked|scheduled|down|in)\b`,
  String.raw`\b(?:appointment|booking|reservation|table|visit)\b[^!?]{0,60}?(?: is|'s| has been)${FILLER} ${DONE}\b`,
  String.raw`^\W*(?:(?:great|perfect|okay|ok|alright|awesome|all)\W+)?${DONE}\W*$`,
].join("|"), "i");
/** Before a claim, these turn it into a condition, a denial, or something the agent looked up. */
const NOT_DONE = /\b(?:if|once|when|before|until|unless|after|no|not|nothing|only|sorry|unfortunately|existing|make sure|whether|let me check|unable|can(?:'t|not)|isn't|haven't|couldn't|see|says?|looks like|shows?)\b/i;

/** What an agent turn says is done ("any" for "you're all set"), or undefined when it claims nothing. English only. */
export function doneClaim(text: string): Kind | undefined {
  const flat = straight(text.slice(0, TEXT_LIMIT)).replace(/\s+/g, " ");
  // "10 a.m. is" is one sentence, so a full stop ends one only before a capital letter.
  for (const sentence of flat.replace(/\b(?:before (?:you go|I let you go|we hang up)|no (?:problem|worries)|not a problem)\b/gi, "").split(/(?<=[!?]|\.(?= \p{Lu})) /u)) {
    const match = DONE_CLAIM.exec(sentence);
    if (!match) continue;
    const upTo = sentence.slice(0, match.index + match[0].length).split(/,? \b(?:but|so)\b /i).at(-1)!;
    if (NOT_DONE.test(upTo)) continue;
    return /cancel/i.test(match[0]) ? "cancel" : /sent$/i.test(match[0].replace(/\W+$/, "")) ? "send" : /\bset$/i.test(match[0]) ? "any" : "book";
  }
  return undefined;
}

type Outcome = { failed?: { name: string; reason: string; claimed: boolean; index: number }; claimedWithoutTool: boolean };

/**
 * What the caller was left with. An action whose last attempt failed fails the call, whatever the agent said and in
 * whatever language. An action without an answer, or a tool whose name says nothing, counts only when the agent went on
 * to say it was done and nothing else in the call did it.
 */
export function callOutcome(steps: VoiceStep[]): Outcome {
  const tools = steps.flatMap((step, index) => (step.kind === "tool" && toolKind(step) !== "read" ? [{ tool: step, index, action: toolKind(step) === "action", kind: actionKind(step.name), reason: toolFailure(step) }] : []));
  const worked = tools.filter((entry) => entry.tool.output !== undefined && !entry.reason);
  const claims = steps.flatMap((step, index) => {
    const kind = step.kind === "turn" && step.speaker === "agent" ? doneClaim(step.text) : undefined;
    return kind ? [{ kind, index }] : [];
  });
  const fits = (claim: Kind, entry: { action: boolean; kind: Kind }) => claim === "any" || claim === entry.kind || !entry.action;

  // Worked out once for all tools, because a call can hold thousands of steps.
  const lastByName = new Map(tools.map((entry) => [entry.tool.name, entry.index]));
  const lastBooked = worked.findLast((entry) => entry.kind === "book")?.index ?? -1;
  const lastEmptyClaim = (["cancel", "send", "book", "any"] as const).map((kind) => {
    const firstWorked = worked.find((entry) => fits(kind, entry))?.index ?? Infinity;
    return { kind, index: claims.findLast((claim) => claim.kind === kind && claim.index < firstWorked)?.index ?? -1 };
  });

  const failures = tools.flatMap((entry) => {
    const { tool, index, action, kind, reason } = entry;
    const done = lastByName.get(tool.name)! > index || kind === "book" && lastBooked > index;
    if (done) return [];
    const claimed = lastEmptyClaim.some((claim) => claim.index > index && fits(claim.kind, entry));
    if (!claimed && !(action && reason) || !action && !reason) return [];
    return [{ name: tool.name, reason: reason ?? "no result came back before the call ended", claimed, index }];
  });
  return {
    failed: failures.find((failure) => failure.claimed) ?? failures[0],
    // After a lookup, "your appointment is on Friday" may just be read out, so no claim is noted there.
    claimedWithoutTool: !steps.some((step) => step.kind === "tool" && !step.readOnly) && claims.some((claim) => claim.kind !== "any"),
  };
}
