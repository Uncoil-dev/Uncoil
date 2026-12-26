import { DEFAULT_REDACTION_RULES, redactString } from "./redaction.ts";

/**
 * Hides private text in what an app or agent writes about a run: feedback, grades and stop reasons. The project's own
 * hiding settings apply, as they do to the text of a step. Only the phone rule is left out: it also takes amounts and
 * dates, which are often the point of a comment.
 */
export function redactComment(text: string, project: { redactionEnabled?: boolean; redactionRules?: string[] }) {
  const chosen = DEFAULT_REDACTION_RULES.filter((rule) => project.redactionRules?.includes(rule));
  const rules = (chosen.length ? chosen : DEFAULT_REDACTION_RULES).filter((rule) => rule !== "phone");
  return project.redactionEnabled === false || !rules.length ? text : redactString(text, rules);
}
