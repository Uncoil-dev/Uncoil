// Fits a text that is too long to send within the cap. The start and the end stay, because a prompt starts with its instructions
// and ends with its newest message. Mask secrets first: half a secret is not recognised by any rule.

/** Text kept while a streamed answer arrives. It is cut to the cap when the step is sent. */
const MAX_STREAM_CHARS = 200_000;
const STREAM_END = `… [truncated after ${MAX_STREAM_CHARS} chars]`;
/** JSON nested deeper than this is cut as plain text. Every level is measured again, so a very deep one would hold up the app. */
const MAX_DEPTH = 50;
/** Most text that a rule of the user gets. Such a rule can take time with the square of the length, on the thread of the app. */
export const MAX_RULE_CHARS = 12_000;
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

const cutNote = (chars: number) => `… [truncated ${chars} chars] …`;
/** A note in a text. A rule of the user may have changed its number, its dots or its case. */
const NOTE = /(?:… )?\[truncated (?!after )(.{1,40}?) chars\](?: …)?/gi;
const LEFT_OUT = /chars\] … (\d+) (?:messages|items) left out"/;
/** Characters a text stands for, with what an earlier cut left out of it. */
const charsIn = (text: string) => [...text.matchAll(NOTE)].reduce((sum, note) => sum + (Number(note[1]) || 0) - note[0].length, text.length);
const sizeOf = (value: unknown) => JSON.stringify(value).length;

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
  const room = Math.max(0, max - cutNote(charsIn(text)).length);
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
  return text.slice(0, head) + cutNote(charsIn(text.slice(head, tail))) + text.slice(tail);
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

/** Leaves items out of the middle of a list. A chat keeps its first message, the newest question, and as many of the newest messages as fit. */
function shrinkList(items: unknown[], max: number): unknown[] {
  const costs = items.map((item) => sizeOf(item) + 1);
  if (items.length > 1 && max < 4 * NOTE_CHARS) return [`${cutNote(charsIn(JSON.stringify(items)))} ${items.length} items left out`];
  const isChat = items.some((item) => typeof roleOf(item) === "string");
  let question = items.length - 1;
  while (question >= 0 && !(roleOf(items[question]) === "user" && !TOOL_RESULT.test(JSON.stringify(items[question])))) question--;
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
      const json = JSON.stringify(item);
      left += Number(LEFT_OUT.exec(json)?.[1] ?? 1);
      chars += charsIn(json) + 1;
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
      chars += charsIn(JSON.stringify(item)) + name;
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

/** Drops the text next to each note, where a cut may have left half of something that a rule would have hidden whole. */
function dropEdges(text: string): string {
  const parts = text.split(NOTE);
  // Nothing was cut next to the note of a left-out message, item or field.
  if (parts.length === 1 || (parts.length === 3 && !parts[0]!.trim() && /^.{1,45} left out$/i.test(parts[2]!))) return text;
  let result = "", chars = 0;
  for (let index = 0; index < parts.length; index += 2) {
    const part = parts[index]!;
    const from = index ? Math.min(MAX_MOVE_CHARS, part.length) : 0;
    const to = index + 1 < parts.length ? Math.max(from, part.length - MAX_MOVE_CHARS) : part.length;
    if (index) result += cutNote(chars + from);
    result += part.slice(from, to);
    chars = part.length - to + (Number(parts[index + 1]) || 0);
  }
  return result;
}

const notesIn = (text: string) => [...text.matchAll(NOTE)].length;

/** Runs a rule of the user on a text of at most `MAX_RULE_CHARS`. What the rule returns still has to be cut to size. */
export function withRule(text: string, rule: (text: string) => string): string {
  const given = cutText(text, MAX_RULE_CHARS);
  const result = rule(given);
  if (given === text || typeof result !== "string") return result;
  // The rule removed a note, so it is unknown where the text was cut. Its start alone has one cut, at the end.
  if (notesIn(result) < notesIn(given)) {
    const start = rule(text.slice(0, MAX_RULE_CHARS)).slice(0, -MAX_MOVE_CHARS);
    return start && start + cutNote(text.length - MAX_RULE_CHARS + MAX_MOVE_CHARS);
  }
  if (/^\s*[{[]/.test(result) && !hasBigNumber(result)) {
    try { return JSON.stringify(JSON.parse(result, (_key, value: unknown) => (typeof value === "string" ? dropEdges(value) : value))); } catch { /* Not JSON. */ }
  }
  return dropEdges(result);
}
