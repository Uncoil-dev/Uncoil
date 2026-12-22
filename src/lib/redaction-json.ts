import { isMessageKey, nameHint, neighbourHint, replyHint, type NumberHint } from "./redaction-numbers.ts";

type Frame = { array: boolean; key: string; parent?: Frame; labels: [string, string][]; hint?: NumberHint; from: number; leaves: number; hidden: boolean };
type Leaf = { from: number; to: number; key: string; frame: Frame; text?: string; isKey?: boolean; previous?: string; masked?: boolean };

export type JsonRules = {
  /** Cleans one decoded string, or the digits of one whole number. */
  clean: (text: string, hint: NumberHint) => string;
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

/**
 * Cleans the values of a JSON text one by one, so a mask can never swallow a quote, an escape or a bracket.
 * Everything that is not masked keeps its exact characters, including numbers too long for JavaScript.
 * Returns undefined when the text is not a JSON object or array.
 */
export function redactJson(text: string, rules: JsonRules, outer?: NumberHint): string | undefined {
  if (!/^\s*[{[]/.test(text)) return undefined;
  try {
    JSON.parse(text);
  } catch {
    return undefined;
  }
  const root: Frame = { array: true, key: "", labels: [], hint: outer, from: 0, leaves: 0, hidden: false };
  const leaves: Leaf[] = [];
  let frame = root;
  let key = "";
  let previous = "";
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (char === "{" || char === "[") {
      const name = frame.array ? frame.key : key;
      frame = { array: char === "[", key: name, parent: frame, labels: [], from: at, leaves: leaves.length, hidden: !frame.array && rules.secret(name, null, false) !== undefined };
    } else if (char === "}" || char === "]") {
      if (frame.hidden) {
        leaves.length = frame.leaves;
        leaves.push({ from: frame.from, to: at + 1, key: frame.key, frame: frame.parent!, masked: true });
      }
      frame = frame.parent!;
    } else if (char === '"') {
      const to = stringEnd(text, at);
      const value = JSON.parse(text.slice(at, to)) as string;
      if (!frame.array && nextChar(text, to) === ":") {
        key = value;
        leaves.push({ from: at, to, key: "", frame, text: value, isKey: true });
      } else {
        const name = frame.array ? frame.key : key;
        if (!frame.array && value.length <= 24) frame.labels.push([key, value]);
        leaves.push({ from: at, to, key: name, frame, text: value, previous });
        if (isMessageKey(name)) previous = value;
      }
      at = to - 1;
    } else if (/[-\d]/.test(char)) {
      const raw = /^-?\d[\d.eE+-]*/.exec(text.slice(at, at + 400))![0];
      leaves.push({ from: at, to: at + raw.length, key: frame.array ? frame.key : key, frame });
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
      const inherited = hintOf(leaf.frame);
      const hint = leaf.isKey ? inherited : leaf.frame.array ? inherited : nameHint(leaf.key, inherited);
      if (!isNumber || /^\d{9,}$/.test(raw)) next = rules.clean(value, hint ?? replyHint(leaf.key, value, leaf.previous ?? ""));
      if (!leaf.isKey && !leaf.frame.array && !/^\[REDACTED_[A-Z_]+\]$/.test(next)) next = rules.secret(leaf.key, value, isNumber) ?? next;
    }
    if (next === value) continue;
    output += text.slice(done, leaf.from) + JSON.stringify(next);
    done = leaf.to;
  }
  return output + text.slice(done);
}
