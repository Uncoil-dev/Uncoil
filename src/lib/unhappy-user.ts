export type UnhappySignal = "wrong" | "human" | "frustration" | "repeat" | "rephrase";

export type UnhappyTurn = { index: number; signals: UnhappySignal[] };

export type UnhappyResult = {
  turns: UnhappyTurn[];
  labels: string[];
  /** Longest run of the same ask asked again, or 0 when shorter than 3. */
  stuck: number;
};

// wrong: the user says the answer was incorrect or did not work. Questions ("is it wrong to...") are skipped.
const WRONG =
  /\b(that'?s|that is|this is|it'?s|it is|you'?re|you are)\s+(not\s+(right|correct)|wrong|incorrect)\b|\bnot what i (asked|meant|wanted)\b|\b(doesn'?t|does not|didn'?t|did not|won'?t|still not)\s+work|\bstill (broken|wrong|not working)\b/;
const QUESTION_START = /^(is|are|was|why|what|when|how|does|do|can|could|would|should)\b/;

// human: the user asks for a person instead of the assistant.
const PERSON = "(human|real person|real human|person|someone|live agent|manager)";
const HUMAN = new RegExp(
  `\\b(i want|i need|can i|could i|let me|get me|put me through|connect me|transfer me)\\b.{0,25}\\b(talk|speak|chat)\\s+(to|with)\\s+(a |an |the )?${PERSON}\\b` +
    `|\\b(i want|i need|get me|give me|connect me to|transfer me to|put me through to)\\s+(a |an |the )?(real person|real human|live agent)\\b`,
);

// frustration: angry words, repeated punctuation, or a shouted message of 3+ words.
const ANGRY =
  /\b(useless|ridiculous|annoying|frustrat\w*|stupid|idiot\w*|waste of (my )?time|ugh|wtf|crap|damn|shit\w*|fuck\w*)\b/;

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim();
}

function isShouting(text: string): boolean {
  const words = text.split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (/[\d:_]/.test(text)) return false;
  return words.length >= 4 && text === text.toUpperCase();
}

// rephrase: not identical, but word sets overlap by Jaccard >= 0.6 (both asks have 4+ words).
function similar(a: string, b: string): boolean {
  const wa = new Set(a.split(" "));
  const wb = new Set(b.split(" "));
  if (wa.size < 4 || wb.size < 4) return false;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared += 1;
  return shared / (wa.size + wb.size - shared) >= 0.6;
}

const CODE_LIKE = /[={};`]|=>/;
// Repeated !/? only counts when it ends a sentence or the message.
const PUNCT_RUN = /[!?]{2,}(\s*$|\s+\p{Lu})/u;

function classify(raw: string, first: boolean): UnhappySignal[] {
  if (first) return [];
  raw = raw.replace(/[’‘]/g, "'");
  const lower = raw.toLowerCase();
  const out: UnhappySignal[] = [];
  const asksQuestion = QUESTION_START.test(lower.trim()) && lower.includes("?");
  if (!asksQuestion && WRONG.test(lower)) out.push("wrong");
  if (HUMAN.test(lower)) out.push("human");
  if (ANGRY.test(lower) || (!CODE_LIKE.test(raw) && PUNCT_RUN.test(raw)) || isShouting(raw.trim())) out.push("frustration");
  return out;
}

/** Rule-based checks for an unhappy user. `messages` holds the user's message per run, oldest first. */
export function findUnhappySignals(messages: string[]): UnhappyResult {
  const turns: UnhappyTurn[] = [];
  const seen = new Set<string>();
  let previous: string | null = null;
  let streak = 1;
  let longest = 1;
  let sawFirst = false;

  messages.forEach((raw, index) => {
    const norm = normalize(raw);
    if (!norm) return;
    const signals = classify(raw, !sawFirst);
    sawFirst = true;
    // Short acknowledgements ("ok", "yes") are not asks, so they never count as repeats.
    if (norm.length >= 12 && norm.split(" ").length >= 3) {
      if (seen.has(norm)) signals.push("repeat");
      else if (previous !== null && similar(previous, norm)) signals.push("rephrase");
      if (signals.includes("repeat") || signals.includes("rephrase")) {
        streak += 1;
        longest = Math.max(longest, streak);
      } else {
        streak = 1;
      }
      seen.add(norm);
      previous = norm;
    }
    if (signals.length) turns.push({ index, signals });
  });

  const stuck = longest >= 3 ? longest : 0;
  const labels: string[] = [];
  if (turns.some((t) => t.signals.some((s) => s === "wrong" || s === "human" || s === "frustration"))) {
    labels.push("Possible frustration");
  }
  if (stuck) labels.push(`Stuck x${stuck}`);
  return { turns, labels, stuck };
}
