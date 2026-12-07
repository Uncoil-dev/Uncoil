import type { Answer } from "@/lib/answers";

/** What an answer page carries beyond its short answer, in the order the page shows it. */
export function answerFormats(a: Answer): string[] {
  const out: string[] = [];
  if (a.steps?.length) out.push(`${a.steps.length} steps`);
  if (a.code?.length) out.push(a.code.length === 1 ? "code" : `${a.code.length} code samples`);
  if (a.table) out.push("table");
  out.push(a.points.length === 1 ? "1 point" : `${a.points.length} points`);
  return out;
}

/** Up to `n` other answers, starting after `slug` and wrapping, so every page links onward. */
export function moreAnswers(all: readonly Answer[], slug: string, n = 3): Answer[] {
  const at = all.findIndex((a) => a.slug === slug);
  if (at === -1) return all.slice(0, n);
  return Array.from({ length: Math.min(n, all.length - 1) }, (_, i) => all[(at + 1 + i) % all.length]);
}
