// Flags wording patterns that read as machine-written prose, based on the
// public "Signs of AI writing" editing guide. Code blocks and inline code are
// ignored so identifiers and sample output never trigger a finding.

const WORDS = [
  "delve", "delves", "delving", "tapestry", "testament", "pivotal", "vibrant",
  "intricate", "intricacies", "interplay", "underscore", "underscores", "underscoring",
  "showcase", "showcases", "showcasing", "garner", "garnered", "boasts", "enduring",
  "realm", "meticulous", "meticulously", "seamless", "seamlessly", "bustling",
  "nestled", "groundbreaking", "renowned", "ever-evolving", "fast-paced",
  "game-changer", "game-changing", "embark", "foster", "fosters", "fostering",
  "unleash", "elevate", "empower", "empowers", "harness", "paramount",
  "multifaceted", "holistic", "synergy", "commendable", "noteworthy",
];

const PHRASES = [
  ["plays? an? (?:vital|crucial|pivotal|key|significant|important) role", "puffery"],
  ["stands as an?", "puffery"],
  ["serves as an? (?:testament|reminder|cornerstone|beacon)", "puffery"],
  ["in the heart of", "puffery"],
  ["(?:evolving|ever-changing|rapidly changing) landscape", "puffery"],
  ["at its core", "puffery"],
  ["a deep dive", "puffery"],
  ["it(?:'|’)?s (?:important|worth|crucial) (?:to note|noting|to remember)", "filler"],
  ["it is (?:important|worth|crucial) (?:to note|noting|to remember)", "filler"],
  ["in summary", "filler"],
  ["in conclusion", "filler"],
  ["to sum up", "filler"],
  ["let(?:'|’)s (?:dive|explore|unpack|break (?:it|this) down)", "filler"],
  ["in today(?:'|’)s", "filler"],
  ["whether you(?:'|’)re an?", "filler"],
  ["i hope this helps", "chatbot"],
  ["great question", "chatbot"],
  ["as of my (?:last|knowledge)", "chatbot"],
  ["experts (?:say|argue|agree|believe|note)", "vague-source"],
  ["(?:industry|recent) reports (?:say|show|suggest)", "vague-source"],
  ["(?:observers|critics|many) (?:note|believe|argue)", "vague-source"],
  ["not (?:only|just|merely)\\b[^.!?\\n]{1,90}\\bbut(?: also)?\\b", "not-only-but"],
  ["(?:it|this)(?:'|’)?s not (?:just )?(?:about )?[^.!?\\n]{1,50}[,;—] (?:it|this)(?:'|’)?s\\b", "not-x-its-y"],
  [", (?:highlighting|underscoring|emphasizing|emphasising|showcasing|reflecting|symbolizing|demonstrating|illustrating|contributing to|ensuring|fostering|cementing)\\b", "ing-tail"],
];

const SMALL = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into", "of", "on", "or", "per", "the", "to", "vs", "via", "with"]);

function stripCode(text) {
  return text
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/`[^`\n]*`/g, (code) => " ".repeat(code.length));
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

function isTitleCase(heading) {
  const words = heading.replace(/[{][^}]*[}]/g, "").split(/\s+/).filter((word) => /^[A-Za-z]/.test(word));
  const checked = words.slice(1).filter((word) => !SMALL.has(word.toLowerCase()));
  if (checked.length < 3) return false;
  const capped = checked.filter((word) => /^[A-Z]/.test(word) && !/^[A-Z0-9]{2,}s?$/.test(word));
  return capped.length / checked.length >= 0.8;
}

export function findAiTells(source) {
  const text = stripCode(source);
  const tells = [];
  const add = (kind, index, match) => tells.push({ kind, line: lineOf(text, index), match: match.trim().slice(0, 80) });

  for (const match of text.matchAll(/—|–(?=\s)|\s--\s/g)) add("dash", match.index, match[0]);

  const wordPattern = new RegExp(`\\b(?:${WORDS.map((word) => word.replace("-", "\\-")).join("|")})\\b`, "gi");
  for (const match of text.matchAll(wordPattern)) add("ai-word", match.index, match[0]);

  for (const [pattern, kind] of PHRASES) {
    for (const match of text.matchAll(new RegExp(pattern, "gi"))) add(kind, match.index, match[0]);
  }

  for (const match of text.matchAll(/^\s*(?:[-*]|\d+\.)\s+\*\*[^*\n]{1,40}?:?\*\*:?\s/gm)) add("bold-label", match.index, match[0]);

  for (const match of text.matchAll(/^#{2,4}\s+(.+)$/gm)) {
    if (isTitleCase(match[1])) add("title-case-heading", match.index, match[1]);
    if (/\p{Extended_Pictographic}/u.test(match[1])) add("emoji-heading", match.index, match[1]);
  }

  return tells.sort((left, right) => left.line - right.line);
}

export function summarizeTells(tells) {
  const counts = {};
  for (const tell of tells) counts[tell.kind] = (counts[tell.kind] ?? 0) + 1;
  return counts;
}
