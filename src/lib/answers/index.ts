import { coreAnswers } from "./core";
import { faqJsonLd, pageMetadata } from "@/lib/seo";
import type { Answer } from "./types";

export type { Answer };

/**
 * Registry of answer pages. To add one, create a file in ./entries that exports
 * an Answer, then import it and add it to this list.
 */
export const answers: readonly Answer[] = [
  ...coreAnswers,
];

/** FAQPage structured data for an answer page: its question and answer. */
export function answerFaqJsonLd(a: Pick<Answer, "question" | "answer">) {
  return faqJsonLd([{ q: a.question, a: a.answer }]);
}

/** Title, canonical and share-card metadata for an answer page. The description is fitted from the full answer so it ends at a sentence or word boundary. */
export function answerMetadata(a: Answer) {
  return pageMetadata({ title: a.title, description: a.answer, path: `/answers/${a.slug}` });
}
