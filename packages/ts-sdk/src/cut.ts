// Fits a text that is too long to send within the cap. The start and the end stay, because a prompt starts with its instructions
// and ends with its newest message. Mask secrets first: half a secret is not recognised by any rule.

/** Text kept while a streamed answer arrives. It is cut to the cap when the step is sent. */
const MAX_STREAM_CHARS = 200_000;
const STREAM_END = `… [truncated after ${MAX_STREAM_CHARS} chars]`;
/** JSON nested deeper than this is cut as plain text. Every level is measured again, so a very deep one would hold up the app. */
const MAX_DEPTH = 50;
/** Share of a text that is kept from its start. The rest is kept from its end. */
const START_SHARE = 0.4;
/** Most of the room that the first message, the newest question and the last message can each count on. */
const KEPT_SHARE = 0.3;
/** Room for a note, with what JSON puts around it. */
const NOTE_CHARS = 90;
/** A shorter piece of a value says too little to be worth its place. */
const MIN_PIECE_CHARS = 80;
/** How far a cut may move to a new line or field. */
const MAX_MOVE_CHARS = 500;
const BOUNDARY = /\n|\\n|,\s?\\*"|\{/g;
const BIG_NUMBER = /[:,[\s]-?\d{16}/;

/** A longer text is cut once before it is cleaned, to about this length. */
export const FIRST_CUT_CHARS = 40_000;
/** What that first cut keeps of a text, of a list and of each long text in it. Far more than is sent, so the places it cuts are left out later. */
const FIRST_HEAD = 16_000;
const FIRST_TAIL = 24_000;
/** A value with more pieces than fit in this is cut as plain text. */
const MAX_FIRST_CUT_CHARS = 200_000;
/** How much of what the first cut keeps may go to leave no half of a secret at the cut. */
const SECRET_REACH = 8_000;
/** Around the numbers that the first cut leaves in its place: how many characters, and for a list how many items. */
const MARK = "\uE000";
const MARKS = new RegExp(`${MARK}(\\d+)(?:,(\\d+))?${MARK}`, "g");

const cutNote = (chars: number) => `… [truncated ${chars} chars] …`;
const sizeOf = (value: unknown) => JSON.stringify(value).length;

/** The length of a text before the first cut. */
function fullLength(text: string): number {
  let length = text.length;
  if (text.includes(MARK)) for (const [mark, chars] of text.matchAll(MARKS)) length += Number(chars) - mark.length;
  return length;
}

/** Adds a piece to a streamed text. A text that gets too long ends before the line or word it stopped in, which may be half a secret. */
export function addText(text: string, piece: string): string {
  const all = text + piece;
  if (all.length <= MAX_STREAM_CHARS - MAX_MOVE_CHARS) return all;
  if (text.endsWith(STREAM_END)) return text;
  if (all.length <= MAX_STREAM_CHARS) return all;
  const start = MAX_STREAM_CHARS - MAX_MOVE_CHARS;
  const end = all.slice(start, MAX_STREAM_CHARS);
  const line = end.lastIndexOf("\n");
  return all.slice(0, start + Math.max(0, line < 0 ? end.search(/\s\S*$/) : line)) + STREAM_END;
}

/**
 * Leaves the middle out of a text. Both cuts move to a new line or field where one is near, so neither part holds half a value, or
 * a value without the name that shows it is a secret.
 */
function cutMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = Math.max(0, max - cutNote(fullLength(text)).length);
  let head = Math.floor(room * START_SHARE);
  let tail = text.length - (room - head);
  const move = Math.min(MAX_MOVE_CHARS, head >> 1);
  const before = text.slice(head - move, head);
  const after = text.slice(tail, tail + move);
  const last = [...before.matchAll(BOUNDARY)].pop() ?? [...before.matchAll(/\s/g)].pop();
  const first = [...after.matchAll(BOUNDARY)][0] ?? [...after.matchAll(/\s/g)][0];
  if (last) head += last.index - move;
  if (first) tail += first.index;
  // Never half of a character that JavaScript stores as two.
  if (/[\uD800-\uDBFF]/.test(text[head - 1] ?? "")) head--;
  if (/[\uDC00-\uDFFF]/.test(text[tail] ?? "")) tail++;
  return text.slice(0, head) + cutNote(fullLength(text.slice(head, tail))) + text.slice(tail);
}

/** Cuts a string inside JSON, where quotes and line breaks take more room than in the text itself. */
function shrinkText(text: string, max: number): string {
  for (let room = max - 2; ; room = Math.floor(room * 0.85)) {
    const short = cutMiddle(text, room);
    if (sizeOf(short) <= max || room < MIN_PIECE_CHARS) return short;
  }
}

/** True for JSON with a number that JavaScript would round when it reads it. */
const hasBigNumber = (json: string) => BIG_NUMBER.test(json) && BIG_NUMBER.test(json.replace(/\\[\s\S]/g, "").replace(/"[^"]*"/g, '""'));

const roleOf = (item: unknown) => (item && typeof item === "object" ? (item as { role?: unknown }).role : undefined);
const TOOL_RESULT = /"(?:tool_result|functionResponse|function_response)"/;

function newestQuestion(items: unknown[]): number {
  let question = items.length - 1;
  while (question >= 0 && !(roleOf(items[question]) === "user" && !TOOL_RESULT.test(JSON.stringify(items[question])))) question--;
  return question;
}

/** Leaves items out of the middle of a list. A chat keeps its first message, the newest question, and as many of the newest messages as fit. */
function shrinkList(items: unknown[], max: number): unknown[] {
  // What the first cut left out of this list counts for its full length, so the same items are kept as without that cut.
  const gaps = items.map((item) => typeof item === "string" && item.startsWith(MARK) ? [...item.matchAll(MARKS)][0] : undefined);
  const costs: number[] = [], lengths: number[] = [];
  items.forEach((item, index) => {
    const json = JSON.stringify(item);
    costs.push(gaps[index] ? Number(gaps[index][1]) : json.length + 1);
    lengths.push(gaps[index] ? Number(gaps[index][1]) : fullLength(json) + 1);
  });
  if (items.length > 1 && max < 4 * NOTE_CHARS) return [`${cutNote(costs.reduce((sum, cost) => sum + cost, 0))} ${items.length} items left out`];
  const isChat = items.some((item) => typeof roleOf(item) === "string");
  const question = newestQuestion(items);
  // The most telling one first: it is also the first to get what is left over.
  const kept = [...new Set([items.length - 1, question, 0])].filter((index) => index >= 0);
  let room = max - 2 - (items.length > 1 ? 2 * NOTE_CHARS : 0);
  const given = new Map<number, number>();
  const give = (index: number, chars: number) => {
    given.set(index, (given.get(index) ?? 0) + chars);
    room -= chars;
  };
  const share = Math.floor(room * KEPT_SHARE);
  for (const index of kept) give(index, Math.min(costs[index]!, share));
  // The first results of a search matter as much as the last ones.
  const endRoom = isChat ? 0 : room * (1 - START_SHARE);
  for (let index = 1; index < items.length && room - costs[index]! >= endRoom; index++) if (!given.has(index)) give(index, costs[index]!);
  for (let index = items.length - 1; index >= 0; index--) {
    if (given.has(index)) continue;
    if (costs[index]! > room) {
      if (room > 2 * MIN_PIECE_CHARS) give(index, room);
      break;
    }
    give(index, costs[index]!);
  }
  for (const index of kept) give(index, Math.min(costs[index]! - given.get(index)!, Math.max(0, room)));

  const result: unknown[] = [];
  let left = 0, chars = 0;
  items.forEach((item, index) => {
    const budget = given.get(index);
    if (budget === undefined) {
      left += Number(gaps[index]?.[2] ?? 1);
      chars += lengths[index]!;
      if (given.get(index + 1) === undefined && index + 1 < items.length) return;
      const note = `${cutNote(chars)} ${left} ${isChat ? "messages" : "items"} left out`;
      // Shaped like a message, so the list can still be read as a chat.
      result.push(isChat ? { role: "truncated", content: note } : note);
      left = chars = 0;
    } else result.push(shrink(item, budget - 1));
  });
  return result;
}

/** Keeps the short fields of an object whole, such as a role or a name, and shares the rest of the room among the long ones. */
function shrinkFields(value: object, max: number): object {
  const fields = Object.entries(value).map(([key, item]) => ({ key, item, name: sizeOf(key) + 2, size: sizeOf(item) }));
  const kept = new Map<string, unknown>();
  let room = max - 2 - NOTE_CHARS;
  let left = 0, chars = 0;
  [...fields].sort((a, b) => a.size - b.size).forEach(({ key, item, name, size }, index) => {
    const share = Math.floor(room / (fields.length - index)) - name;
    // Of very many fields the shortest are kept, until half of the room that is left is not enough.
    if (size <= share || (share < MIN_PIECE_CHARS && size + name <= room / 2)) kept.set(key, item);
    else if (share >= MIN_PIECE_CHARS) kept.set(key, shrink(item, share));
    else {
      left++;
      chars += fullLength(JSON.stringify(item)) + name;
      return;
    }
    room -= name + sizeOf(kept.get(key));
  });
  const entries = fields.filter(({ key }) => kept.has(key)).map(({ key }) => [key, kept.get(key)]);
  return Object.fromEntries(left ? [...entries, ["…", `${cutNote(chars)} ${left} fields left out`]] : entries);
}

function shrink(value: unknown, max: number): unknown {
  if (sizeOf(value) <= max) return value;
  if (typeof value === "string") return shrinkText(value, max);
  if (Array.isArray(value)) return shrinkList(value, max);
  return value && typeof value === "object" ? shrinkFields(value, max) : value;
}

const isDeep = (value: unknown, left = MAX_DEPTH): boolean =>
  !!value && typeof value === "object" && (left === 0 || Object.values(value).some((item) => isDeep(item, left - 1)));

/** The text within `max` characters. A JSON object or list stays valid JSON, so a long prompt can still be read as messages. */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  if (/^\s*[{[]/.test(text)) {
    try {
      const value: unknown = hasBigNumber(text) ? undefined : JSON.parse(text);
      const deep = isDeep(value);
      // Many small pieces with a note each can come out a little too long, so it tries again with less room.
      for (let room = max; value !== undefined && !deep && room > max / 2; room = Math.floor(room * 0.9)) {
        const short = JSON.stringify(shrink(value, room));
        if (short.length <= max) return short;
      }
    } catch { /* Not JSON, or nested too deep to walk. */ }
  }
  return cutMiddle(text, max);
}

/** Whether a word ends here: at white space, a quote, a comma or a closing brace, as the values in the secret rules do. */
function endsWord(text: string, at: number): boolean {
  const code = text.charCodeAt(at);
  return code <= 32 || code === 34 || code === 39 || code === 44 || code === 125 || code === 160;
}
const KEY_START = "-----BEGIN ", KEY_END = "-----END ";
/** The name that shows the word after it to be a secret. */
const SECRET_NAME = String.raw`(?:bearer|basic|api[_-]?key|password|secret|token)\\*["']?\s*[:=]?\s*(?:\\*["'])?`;
const NAME_BEFORE = new RegExp(`${SECRET_NAME}$`, "i");
/** The start of a token inside a word. No rule recognises a token by its end alone. */
const IN_SECRET = /(?:sk|pk|rk)[-_]|gh[pousr]_|github_pat_|xox[abposr]-|(?:api[_-]?key|password|secret|token)\\*["']?[:=]/i;
/** The start or the end of a number in groups, such as a phone or a card number. */
const NUMBER_AFTER = /^[\d+(]/;
const NUMBER_BEFORE = /[\d+(][\d\s().+-]{0,40}$/;
const MAX_WORDS_SKIPPED = 20;

class Uncuttable extends Error {}

/** Whether the word that starts here stands right after a name that shows it to be a secret. */
const isNamed = (text: string, at: number) => NAME_BEFORE.test(text.slice(Math.max(0, at - 60), at));

/** A cut inside this very long word. That is fine for encoded data, and not for a token: its second half would look like any text. */
function checkLongWord(text: string, from: number, to: number) {
  const jwt = text.indexOf("eyJ", from), dot = jwt < 0 ? -1 : text.indexOf(".", jwt);
  if ((dot >= 0 && dot < to && text.slice(dot + 1, to).includes(".")) || isNamed(text, from) || IN_SECRET.test(text.slice(from, to))) throw new Uncuttable();
}

function wordStart(text: string, at: number): number {
  while (at > 0 && !endsWord(text, at - 1)) at--;
  return at;
}

function wordEnd(text: string, at: number): number {
  while (at < text.length && !endsWord(text, at)) at++;
  return at;
}

/** The last place up to `at` where the text before it holds no half of a secret. Throws when that is far away. */
function safeEnd(text: string, at: number): number {
  const before = text.slice(0, at);
  const key = before.lastIndexOf(KEY_START);
  let end = key > before.lastIndexOf(KEY_END) ? key : at;
  const from = wordStart(text, end);
  if (end - from >= SECRET_REACH) checkLongWord(text, from, wordEnd(text, at));
  else end = from;
  if (at - end >= SECRET_REACH) throw new Uncuttable();
  return end - (NUMBER_BEFORE.exec(text.slice(Math.max(0, end - 50), end))?.[0].length ?? 0);
}

/** The first place from `at` on where the text after it holds no half of a secret. */
function safeStart(text: string, at: number): number {
  const after = text.slice(at);
  const keyStart = after.indexOf(KEY_START), keyEnd = after.indexOf(KEY_END);
  let start = keyEnd >= 0 && (keyStart < 0 || keyEnd < keyStart) ? at + keyEnd + KEY_END.length : at;
  if (start - at >= SECRET_REACH) throw new Uncuttable();
  for (let words = 0; words < MAX_WORDS_SKIPPED; words++) {
    const end = wordEnd(text, start);
    if (end - start >= SECRET_REACH) {
      checkLongWord(text, wordStart(text, start), end);
      return start;
    }
    start = end;
    while (start < text.length && endsWord(text, start)) start++;
    if (!NUMBER_AFTER.test(text[start] ?? "") && !isNamed(text, start)) break;
  }
  return start;
}

/** The start of a long text, about `FIRST_CUT_CHARS` of it. Undefined when that would end in a secret. */
export function firstPart(text: string): string | undefined {
  try { return text.slice(0, safeEnd(text, FIRST_CUT_CHARS)); } catch { return undefined; }
}

/** The text holds a place where the first cut left something out. */
export const isCutFirst = (text: string) => text.includes(MARK);

function cutLongText(text: string, parts = 1): string {
  if (text.length <= FIRST_CUT_CHARS / parts) return text;
  const head = safeEnd(text, FIRST_HEAD / parts), tail = safeStart(text, text.length - FIRST_TAIL / parts);
  return `${text.slice(0, head)}${MARK}${tail - head}${MARK}${text.slice(tail)}`;
}

/**
 * Keeps the items at both ends of a list, and the newest question of a chat. A long text in it is cut to half, so that a few of them
 * fit at each end: the message before the last one is often sent in part.
 */
function cutLongList(items: unknown[]): unknown[] {
  const kept = new Map<number, unknown>();
  let room = 0;
  const keep = (index: number) => {
    const item = cutValue(items[index], 2);
    kept.set(index, item);
    // A long one fills no more than half of the start, so the short ones after it are there too.
    room -= Math.min(sizeOf(item) + 1, FIRST_HEAD / 2);
  };
  room = FIRST_HEAD;
  for (let index = 0; index < items.length && room > 0; index++) keep(index);
  room = FIRST_TAIL;
  for (let index = items.length - 1; !kept.has(index) && index >= 0 && room > 0; index--) keep(index);
  if (kept.size === items.length) return [...items.keys()].map((index) => kept.get(index));
  const question = newestQuestion(items);
  if (question >= 0 && !kept.has(question)) keep(question);
  const result: unknown[] = [];
  let left = 0, chars = 0;
  for (let index = 0; index <= items.length; index++) {
    if (index < items.length && !kept.has(index)) {
      left++;
      chars += sizeOf(items[index]) + 1;
      continue;
    }
    if (left) result.push(`${MARK}${chars},${left}${MARK}`);
    left = chars = 0;
    if (index < items.length) result.push(kept.get(index));
  }
  return result;
}

function cutValue(value: unknown, parts = 1): unknown {
  if (typeof value === "string") return cutLongText(value, parts);
  if (Array.isArray(value)) return cutLongList(value);
  return value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cutValue(item, parts)])) : value;
}

/**
 * A first, rough cut of a long text that still has its secrets. JSON stays JSON, and `cutText` makes the same of it as of the whole text.
 * Undefined when the text has to be cleaned whole, because the cut goes through a secret.
 */
export function cutFirst(text: string): string | undefined {
  if (text.includes(MARK)) return undefined;
  try {
    if (/^\s*[{[]/.test(text)) {
      let value: unknown;
      try { value = hasBigNumber(text) ? undefined : JSON.parse(text); } catch { /* not JSON */ }
      if (value !== undefined && !isDeep(value)) {
        const short = JSON.stringify(cutValue(value));
        if (short.length <= MAX_FIRST_CUT_CHARS) return short;
      }
    }
    return cutLongText(text);
  } catch (error) {
    if (error instanceof Uncuttable) return undefined;
    throw error;
  }
}

/**
 * Runs a rule of the user. On a text longer than `max` it gets the start alone, and only that start is sent. On the whole text a rule
 * can take time with the square of the length, and on several parts it can miss a value that lies across a cut.
 */
export function withRule(text: string, max: number, rule: (text: string) => string): string {
  if (text.length <= max) return rule(text);
  const start = rule(text.slice(0, max));
  // The last characters may be half of a value that the rule would have hidden.
  return start && typeof start === "string" ? `${start.slice(0, -MAX_MOVE_CHARS)}… [truncated ${text.length - max + MAX_MOVE_CHARS} chars]` : start;
}
