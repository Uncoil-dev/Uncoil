/**
 * Prompt diff: compares an old and a new version of a prompt word by word and
 * lists the instructions ("must", "never", "always", "don't" ...) that were
 * dropped, reworded or added. Pure functions, run in the browser.
 */

export type DiffPart = { kind: "same" | "added" | "removed"; text: string };

/** Words and the whitespace between them, so joining the pieces gives back the exact text. */
export function splitWords(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

/** Most edits the word diff will search for before it falls back to whole lines; keeps huge rewrites fast and small in memory. */
const MAX_EDITS = 2_000;

/** Shortest edit script between two lists (Myers' algorithm), as same/added/removed runs, or null when they differ by more than `maxEdits`. */
function diffLists(a: string[], b: string[], maxEdits = MAX_EDITS): DiffPart[] | null {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  const max = n + m;

  // trace[d] holds the furthest x reached on diagonals -d..d after d edits.
  const trace: Int32Array[] = [];
  const at = (row: Int32Array, d: number, k: number) => row[k + d];
  let found = max === 0;
  let prev = new Int32Array(1);
  for (let d = 0; d <= max && !found; d++) {
    if (d > maxEdits) return null;
    const row = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) {
      const down = d > 0 && (k === -d || (k !== d && at(prev, d - 1, k - 1) < at(prev, d - 1, k + 1)));
      let x = d === 0 ? 0 : down ? at(prev, d - 1, k + 1) : at(prev, d - 1, k - 1) + 1;
      let y = x - k;
      while (x < n && y < m && midA[x] === midB[y]) {
        x++;
        y++;
      }
      row[k + d] = x;
      if (x >= n && y >= m) found = true;
    }
    trace.push(row);
    prev = row;
  }

  // Walk back from the end to recover the edits.
  const edits: DiffPart[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d > 0; d--) {
    const before = trace[d - 1];
    const k = x - y;
    const down = k === -d || (k !== d && at(before, d - 1, k - 1) < at(before, d - 1, k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = at(before, d - 1, prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      y--;
      edits.push({ kind: "same", text: midA[--x] });
    }
    if (down) edits.push({ kind: "added", text: midB[--y] });
    else edits.push({ kind: "removed", text: midA[--x] });
  }
  while (x > 0 && y > 0) {
    y--;
    edits.push({ kind: "same", text: midA[--x] });
  }

  const parts: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    if (!text) return;
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  push("same", a.slice(0, start).join(""));
  for (let i = edits.length - 1; i >= 0; i--) push(edits[i].kind, edits[i].text);
  push("same", a.slice(endA).join(""));
  return parts;
}

function wholesale(before: string, after: string): DiffPart[] {
  const parts: DiffPart[] = [];
  if (before) parts.push({ kind: "removed", text: before });
  if (after) parts.push({ kind: "added", text: after });
  return parts;
}

/** Folds whitespace-only "same" pieces sitting between two changes into the change, so edits read as whole phrases. */
function joinPhrases(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const changedAround = i > 0 && i < parts.length - 1 && parts[i - 1].kind !== "same" && parts[i + 1].kind !== "same";
    if (p.kind === "same" && changedAround && /^[ \t]+$/.test(p.text)) {
      // Keep removed text before added text, the order both sides are read in.
      push("removed", p.text);
      push("added", p.text);
      continue;
    }
    push(p.kind, p.text);
  }
  // Re-order any added piece that ended up before a removed one within a block of changes.
  const sorted: DiffPart[] = [];
  for (let i = 0; i < out.length; ) {
    if (out[i].kind === "same") {
      sorted.push(out[i++]);
      continue;
    }
    let removed = "";
    let added = "";
    while (i < out.length && out[i].kind !== "same") {
      if (out[i].kind === "removed") removed += out[i].text;
      else added += out[i].text;
      i++;
    }
    sorted.push(...wholesale(removed, added));
  }
  return sorted;
}

/**
 * Diff of two prompts the way a reviewer reads it: whole lines first, then
 * word by word inside lines that were edited. Lines that only appear on one
 * side stay whole. Huge rewrites fall back to showing the text as replaced.
 */
export function diffPrompts(before: string, after: string): DiffPart[] {
  const lines = diffLists(before.split(/(?<=\n)/), after.split(/(?<=\n)/)) ?? wholesale(before, after);
  const out: DiffPart[] = [];
  for (let i = 0; i < lines.length; ) {
    if (lines[i].kind === "same") {
      out.push(lines[i++]);
      continue;
    }
    let removed = "";
    let added = "";
    while (i < lines.length && lines[i].kind !== "same") {
      if (lines[i].kind === "removed") removed += lines[i].text;
      else added += lines[i].text;
      i++;
    }
    if (removed && added) {
      const removedLines = removed.split(/(?<=\n)/);
      const addedLines = added.split(/(?<=\n)/);
      // Pair each removed line with the most alike added line after the last pair; unpaired lines stay whole.
      let next = 0;
      let unpaired = "";
      for (const a of removedLines) {
        let best = -1;
        let bestScore = 0.3;
        for (let j = next; j < addedLines.length; j++) {
          const score = overlap(a, addedLines[j]);
          if (score >= bestScore) {
            best = j;
            bestScore = score;
          }
        }
        if (best < 0) {
          unpaired += a;
          continue;
        }
        out.push(...wholesale(unpaired, addedLines.slice(next, best).join("")));
        unpaired = "";
        out.push(...joinPhrases(diffLists(splitWords(a), splitWords(addedLines[best])) ?? wholesale(a, addedLines[best])));
        next = best + 1;
      }
      out.push(...wholesale(unpaired, addedLines.slice(next).join("")));
    } else out.push(...wholesale(removed, added));
  }
  return joinPhrases(out);
}

const RULE_WORDS = /\b(must|never|always|don'?t|do not|cannot|can'?t|should not|shouldn'?t|only|required?|avoid|forbidden|under no circumstances)\b/i;

/** Lines and sentences that read as an instruction the model has to follow. */
export function findRules(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\n+/)) {
    for (const sentence of line.split(/(?<=[.!?])\s+(?=[A-Z"'(])/)) {
      const clean = sentence.replace(/^[\s>*\-•\d.)]+/, "").trim();
      if (clean && RULE_WORDS.test(clean)) out.push(clean);
    }
  }
  return out;
}

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim();
const wordSet = (s: string) => new Set(normalize(s).split(" ").filter(Boolean));

/** Share of words two sentences have in common (0 to 1). */
export function overlap(a: string, b: string): number {
  const x = wordSet(a);
  const y = wordSet(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

export type RuleChange =
  | { kind: "removed"; before: string }
  | { kind: "reworded"; before: string; after: string }
  | { kind: "added"; after: string };

/** How alike a dropped rule and a new one must be to count as the same rule reworded. */
const REWORD_MATCH = 0.45;

/** Instructions that disappeared, changed wording or are new in the second prompt. */
export function compareRules(before: string, after: string): RuleChange[] {
  const oldRules = findRules(before);
  const newRules = findRules(after);
  const oldSet = new Set(oldRules.map(normalize));
  const newSet = new Set(newRules.map(normalize));
  const gone = oldRules.filter((r) => !newSet.has(normalize(r)));
  const fresh = newRules.filter((r) => !oldSet.has(normalize(r)));
  const used = new Set<number>();
  const changes: RuleChange[] = [];
  for (const rule of gone) {
    let best = -1;
    let bestScore = REWORD_MATCH;
    fresh.forEach((candidate, i) => {
      if (used.has(i)) return;
      const score = overlap(rule, candidate);
      if (score >= bestScore) {
        best = i;
        bestScore = score;
      }
    });
    if (best >= 0) {
      used.add(best);
      changes.push({ kind: "reworded", before: rule, after: fresh[best] });
    } else changes.push({ kind: "removed", before: rule });
  }
  fresh.forEach((rule, i) => {
    if (!used.has(i)) changes.push({ kind: "added", after: rule });
  });
  return changes;
}

/** Words added and removed, ignoring whitespace-only changes. */
export function diffStats(parts: DiffPart[]): { added: number; removed: number } {
  const words = (s: string) => (s.match(/\S+/g) ?? []).length;
  let added = 0;
  let removed = 0;
  for (const p of parts) {
    if (p.kind === "added") added += words(p.text);
    if (p.kind === "removed") removed += words(p.text);
  }
  return { added, removed };
}
