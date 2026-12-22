import { isMessageKey, MAX_LABEL, nameHint, neighbourHint, replyHint, type NumberHint } from "./redaction-numbers.ts";

type Frame = { array: boolean; key: string; parent?: Frame; labels: [string, string][]; hint?: NumberHint; from: number; leaves: number; hidden: boolean; tokens: boolean; values: number; onlyReasons: boolean };
type Leaf = { from: number; to: number; key: string; frame: Frame; text?: string; isKey?: boolean; previous?: string; masked?: boolean };

export type JsonRules = {
  /** Cleans one decoded string, or the digits of one whole number. */
  clean: (text: string, hint: NumberHint) => string;
  /** True for a field such as `tokens`, where only strings that look like credentials are hidden. */
  isTokenList: (key: string) => boolean;
  looksLikeCredential: (text: string) => boolean;
  /** True for text that says what is wrong with a value, such as "must not be empty". Such a value under a secret name is kept. */
  isReason: (text: string) => boolean;
  /** The mask for a value whose field name marks it as a secret, or undefined. `null` stands for an object or array. */
  secret: (key: string, value: string | null, isNumber: boolean) => string | undefined;
};

function stringEnd(text: string, start: number) {
  let end = start + 1;
  while (text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
  return end + 1;
}

function nextChar(text: string, from: number) {
  while (/\s/.test(text[from] ?? "x")) from++;
  return text[from];
}

// Size limits cut long payloads and leave a note like "… [truncated 120 chars]".
const CUT_NOTE = /\s*…\s*\[(?:truncated|trimmed)[^\]\n]*\]\s*$/;

function isJson(text: string) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Finds the characters that close a JSON text cut off at any point, or undefined when it is not JSON up to the cut. */
function closeCutJson(text: string): string | undefined {
  const open: string[] = [];
  let cutString = false;
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (char === "{" || char === "[") open.push(char === "{" ? "}" : "]");
    else if (char === "}" || char === "]") {
      if (open.pop() !== char) return undefined;
    } else if (char === '"') {
      at++;
      while (at < text.length && text[at] !== '"') at += text[at] === "\\" ? 2 : 1;
      cutString = at >= text.length;
    }
  }
  if (!open.length) return undefined;
  const closers = open.reverse().join("");
  // What can be missing right at the cut: the rest of an escape, a value, a colon, or a word such as true.
  const tails = cutString
    ? ["", "\\", "0", "00", "000", "0000"].flatMap((escape) => [`${escape}"`, `${escape}":null`])
    : ["", "null", ":null", '"":null', "0", ...["true", "false", "null"].flatMap((word) => [1, 2, 3, 4].map((from) => word.slice(from)).filter(Boolean))];
  for (const tail of tails) {
    try {
      JSON.parse(text + tail + closers);
      return tail + closers;
    } catch {
      // Try the next ending.
    }
  }
  return undefined;
}

/**
 * Cleans the values of a JSON text one by one, so a mask can never swallow a quote, an escape or a bracket.
 * Everything that is not masked keeps its exact characters, including numbers too long for JavaScript.
 * A text cut off by a size limit is read up to the cut. Returns undefined when the text is not a JSON object or array.
 */
export function redactJson(source: string, rules: JsonRules, outer?: NumberHint): string | undefined {
  if (!/^\s*[{[]\s*(?:["{[\]}\d-]|true|false|null|$)/.test(source)) return undefined;
  let text = source;
  let note = "";
  let closing = "";
  try {
    JSON.parse(text);
  } catch {
    note = CUT_NOTE.exec(source.slice(-200))?.[0] ?? "";
    text = source.slice(0, source.length - note.length);
    const missing = note && isJson(text) ? "" : closeCutJson(text);
    if (missing === undefined) return undefined;
    closing = missing;
    text += missing;
  }
  const root: Frame = { array: true, key: "", labels: [], hint: outer, from: 0, leaves: 0, hidden: false, tokens: false, values: 0, onlyReasons: true };
  const leaves: Leaf[] = [];
  let frame = root;
  // Each object knows whether it holds only reasons, so closing one never looks at its contents again.
  const addValue = (count: number, onlyReasons: boolean) => {
    frame.values += count;
    frame.onlyReasons &&= onlyReasons;
  };
  let key = "";
  let previous = "";
  let cutFrame: Frame | undefined;
  const cutAt = closing ? text.length - closing.length : Infinity;
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (char === "{" || char === "[") {
      const name = frame.array ? frame.key : key;
      frame = { array: char === "[", key: name, parent: frame, labels: [], from: at, leaves: leaves.length, tokens: frame.tokens || rules.isTokenList(name), values: 0, onlyReasons: true, hidden: !frame.array && rules.secret(name, null, false) !== undefined };
    } else if (char === "}" || char === "]") {
      if (at >= cutAt) cutFrame ??= frame;
      const closed = frame;
      frame = closed.parent!;
      // A validation error lists what is wrong with a secret field, not the secret.
      // An empty object or list has nothing to hide, and being empty is often the clue.
      const isEmpty = nextChar(text, closed.from + 1) === char;
      const masked = closed.hidden && !isEmpty && !(closed.values > 0 && closed.onlyReasons);
      if (masked) {
        leaves.length = closed.leaves;
        leaves.push({ from: closed.from, to: at + 1, key: closed.key, frame, masked: true });
      }
      addValue(masked ? 1 : closed.values, !masked && closed.onlyReasons);
    } else if (char === '"') {
      const to = stringEnd(text, at);
      const value = JSON.parse(text.slice(at, to)) as string;
      if (!frame.array && nextChar(text, to) === ":") {
        key = value;
        leaves.push({ from: at, to, key: "", frame, text: value, isKey: true });
      } else {
        const name = frame.array ? frame.key : key;
        if (!frame.array && value.length <= MAX_LABEL) frame.labels.push([key, value]);
        leaves.push({ from: at, to, key: name, frame, text: value, previous });
        addValue(1, frame.onlyReasons && rules.isReason(value));
        if (isMessageKey(name)) previous = value;
      }
      at = to - 1;
    } else if (/[-\d]/.test(char)) {
      const raw = /^-?\d[\d.eE+-]*/.exec(text.slice(at, at + 400))![0];
      leaves.push({ from: at, to: at + raw.length, key: frame.array ? frame.key : key, frame });
      addValue(1, false);
      at += raw.length - 1;
    }
  }

  const hintOf = (target: Frame): NumberHint => {
    // Walks up without recursion: deeply nested arrays would overflow the stack.
    const path: Frame[] = [];
    let current: Frame | undefined = target;
    while (current && !("hint" in current)) {
      path.push(current);
      current = current.parent;
    }
    let hint = current?.hint;
    for (const item of path.reverse()) {
      hint = item.parent?.array ? hint : nameHint(item.key, hint);
      hint = neighbourHint(item.labels) ?? hint;
      item.hint = hint;
    }
    return hint;
  };

  let output = "";
  let done = 0;
  for (const leaf of leaves) {
    const raw = text.slice(leaf.from, leaf.to);
    const isNumber = leaf.text === undefined && !leaf.masked;
    const value = leaf.text ?? raw;
    let next = value;
    if (leaf.masked) next = rules.secret(leaf.key, null, false)!;
    else {
      // The field that names a value can sit behind the cut, so the object being cut counts as naming a person's number.
      const inherited = hintOf(leaf.frame) ?? (leaf.frame === cutFrame && cutFrame.parent !== root ? "personal" : undefined);
      const hint = leaf.isKey ? inherited : leaf.frame.array ? inherited : nameHint(leaf.key, inherited);
      if (isNumber) {
        // Spreadsheet tools write whole numbers as 4155550132.0. The digits decide, and the whole value is hidden.
        const digits = /^-?(\d{9,})(?:\.0*)?$/.exec(raw)?.[1];
        const cleaned = digits === undefined ? undefined : rules.clean(digits, hint);
        if (cleaned !== digits) next = cleaned!;
      } else next = rules.clean(value, hint ?? replyHint(leaf.key, value, leaf.previous ?? ""));
      if (!leaf.isKey && !leaf.frame.array && !/^\[REDACTED_[A-Z_]+\]$/.test(next)) next = rules.secret(leaf.key, value, isNumber) ?? next;
    }
    if (leaf.frame.tokens && !leaf.isKey && leaf.text !== undefined && next === value && rules.looksLikeCredential(value)) next = "[REDACTED_SECRET]";
    if (next === value) continue;
    output += text.slice(done, leaf.from) + JSON.stringify(next);
    done = leaf.to;
  }
  output += text.slice(done);
  // The characters added to read a cut text come off again, unless a mask replaced them.
  return (closing && output.endsWith(closing) ? output.slice(0, output.length - closing.length) : output) + note;
}
