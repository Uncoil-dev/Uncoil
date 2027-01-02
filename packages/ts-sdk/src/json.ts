// Writes an app's value as JSON within a budget of work. Objects that point at each other have no end of paths through them, and a
// list can hold millions of items, while only the start and the end of the text are sent.

/** Most values and characters that are written in full. Past this the value is shortened first. */
const MAX_VALUES = 100_000;
const MAX_CHARS = 10_000_000;
/** What a shortened value may hold, in values. A text counts as one for each 50 characters. */
const SHORT_VALUES = 20_000;
const CHARS_PER_VALUE = 50;
/** Most that one item or field may take of the room its list or object has. */
const ITEM_SHARE = 0.25;
const START_SHARE = 0.4;
const MAX_DEPTH = 50;

const TOO_LARGE = new Error("too large to write in full");

/** Throws once a JSON replacer has seen more than the budget. */
export function createBudget() {
  let values = 0, chars = 0;
  return (value: unknown) => {
    if (typeof value === "string") chars += value.length;
    if (++values > MAX_VALUES || chars > MAX_CHARS) throw TOO_LARGE;
  };
}

/** JSON of the value. `write` does it in full within a budget, and `read` gives a value in the form that `write` would give it. */
export function boundedJson(value: unknown, write: () => string | undefined, read: (holder: unknown, key: string, value: unknown) => unknown): string | undefined {
  try { return write(); } catch (error) { if (error !== TOO_LARGE) throw error; }
  return JSON.stringify(shorten(value, read));
}

/** A copy with the first and the last items of long lists, and "[truncated]" where something is left out. */
export function shorten(root: unknown, read: (holder: unknown, key: string, value: unknown) => unknown = (_holder, _key, value) => value): unknown {
  const path: unknown[] = [];
  let used = 0;

  const copy = (holder: object, key: string, room: number): unknown => {
    let original = (holder as Record<string, unknown>)[key];
    const toJSON = (original as { toJSON?: unknown } | undefined | null)?.toJSON;
    if (typeof toJSON === "function") original = toJSON.call(original, key);
    used++;
    const value = read(holder, key, original);
    if (typeof value === "string") used += value.length / CHARS_PER_VALUE;
    if (typeof value !== "object" || value === null) return value;
    if (path.includes(original)) return "[Circular]";
    if (room < 2 || path.length >= MAX_DEPTH) return "[truncated]";
    path.push(original);
    const short = Array.isArray(value) ? copyList(value, room) : copyFields(value, room);
    path.pop();
    return short;
  };

  const copyList = (items: unknown[], room: number): unknown[] => {
    const start = used;
    const left = () => room - (used - start);
    const item = (index: number) => copy(items, String(index), Math.min(room * ITEM_SHARE, left()));
    const head: unknown[] = [];
    while (head.length < items.length && used - start < room * START_SHARE) head.push(item(head.length));
    const tail: unknown[] = [];
    let end = items.length;
    // The newest message is the last item, so that one is always there.
    while (end > head.length && (end === items.length || left() > 0)) tail.push(item(--end));
    const skipped = end - head.length;
    return [...head, ...(skipped ? [`[truncated] ${skipped} items left out`] : []), ...tail.reverse()];
  };

  const copyFields = (fields: object, room: number): object => {
    const start = used;
    const keys = Object.keys(fields);
    const kept = keys.slice(0, room);
    const entries: [string, unknown][] = kept.map((key, index) => [key, copy(fields, key, (room - (used - start)) / (kept.length - index))]);
    if (keys.length > kept.length) entries.push(["\u2026", `[truncated] ${keys.length - kept.length} fields left out`]);
    return Object.fromEntries(entries);
  };

  return copy({ "": root }, "", SHORT_VALUES);
}
