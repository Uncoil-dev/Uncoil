/**
 * Flags wording that reads as machine-written, based on the public list of signs of AI writing.
 * Word and phrase signs are found by search; sentence shape (rule of three, vague claims) still needs a read.
 * Usage: node scripts/ai-writing-signs.mjs [files...]   (defaults to every published blog post)
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const SIGNS = [
  ["long dash", /—|\s–\s/g],
  ["AI word", /\b(?:delve[sd]?|delving|tapestry|testament|underscor(?:e|es|ed|ing)|pivotal|intricac(?:y|ies)|intricate|meticulous(?:ly)?|showcas(?:e|es|ed|ing)|boasts?|bolster(?:s|ed)?|garner(?:s|ed)?|fosters?|fostering|vibrant|enduring|interplay|multifaceted|seamless(?:ly)?|leverag(?:e|es|ed|ing)|empower(?:s|ing)?|unlock(?:s|ing)?|elevate[sd]?|game-?changer|cutting-edge|groundbreaking|renowned|nestled|realm|holistic|paramount|navigat(?:e|ing) the (?:complex|landscape))\b/gi],
  ["significance puffery", /\b(?:stands as|serves as|is a testament|a (?:crucial|pivotal|vital|key) role|evolving landscape|ever-evolving|in today's (?:fast-paced|rapidly)|setting the stage|indelible|deeply rooted|plays a (?:crucial|vital|key|pivotal) role|broader (?:trend|landscape)|in the (?:world|realm) of)\b/gi],
  ["empty -ing tail", /,\s(?:highlighting|underscoring|emphasizing|ensuring|reflecting|symbolizing|fostering|showcasing|contributing to)\b/gi],
  ["not X but Y", /\b(?:not (?:just|only|merely) [^.]{1,60}?,? but(?: also)?|it'?s not [^.]{1,40}?, it'?s|isn't (?:just )?[^.]{1,40}?, it'?s)\b/gi],
  ["not just tail", /,?\s(?:not (?:just|only|merely)|rather than just)\s/gi],
  ["vague authority", /\b(?:experts (?:say|agree|argue)|studies show|industry reports|many (?:teams|developers|experts) (?:believe|agree)|it is widely (?:known|accepted))\b/gi],
  ["summary opener", /(?:^|\n)\s*(?:In (?:summary|conclusion)|Overall|Ultimately|In essence),/gi],
  ["chatbot leftover", /\b(?:I hope this helps|let me know if|as an AI|certainly!|great question|here's a (?:breakdown|comprehensive))\b/gi],
  ["Additionally opener", /(?:^|[.!?]\s+)(?:Additionally|Furthermore|Moreover),/g],
];

/** Prose only: blank out code blocks and inline code so example output is not flagged, keeping line numbers. */
export function prose(text) {
  return text.replace(/```[\s\S]*?```/g, (block) => block.replace(/[^\n]/g, " ")).replace(/`[^`\n]*`/g, (code) => " ".repeat(code.length));
}

export function findSigns(text) {
  const body = prose(text);
  const hits = [];
  for (const [kind, re] of SIGNS) {
    for (const m of body.matchAll(re)) {
      const line = body.slice(0, m.index).split("\n").length;
      hits.push({ kind, match: m[0].trim(), line });
    }
  }
  return hits;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("ai-writing-signs.mjs")) {
  const dir = "content/blog";
  const files = process.argv.slice(2).length
    ? process.argv.slice(2)
    : readdirSync(dir).filter((f) => f.endsWith(".mdoc")).map((f) => join(dir, f)).filter((f) => !/^draft:\s*true/m.test(readFileSync(f, "utf8")));
  let total = 0;
  for (const f of files) {
    const hits = findSigns(readFileSync(f, "utf8"));
    total += hits.length;
    if (!hits.length) continue;
    console.log(`\n${f}: ${hits.length}`);
    for (const h of hits) console.log(`  ${h.line}  ${h.kind}: ${h.match}`);
  }
  console.log(`\n${total} sign(s) in ${files.length} file(s)`);
  process.exitCode = total ? 1 : 0;
}
