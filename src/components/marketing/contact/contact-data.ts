export const FAILURE_MAIL_SUBJECT = "One agent failure";

export const FAILURE_MAIL_BODY = `Hi Uncoil,

My agent failed, and I would like to know if Uncoil can help.

Agent use case:
Failure symptom:
What it cost:
Framework or stack:
Sanitized staging evidence available:`;

const mail = (to: string, subject: string, body?: string) =>
  `mailto:${to}?subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ""}`;

export const FAILURE_MAIL_HREF = mail("hello@uncoil.dev", FAILURE_MAIL_SUBJECT, FAILURE_MAIL_BODY);

/** The three inboxes, each with the address and subject its button pre-fills. */
export const ROUTES = [
  {
    title: "One agent failure",
    line: "Free, by email. Describe one failure and we tell you whether Uncoil can help.",
    body: "Write down the symptom and your stack. We answer by email whether Uncoil can help and what sanitized evidence it would need. The answer does not include a full investigation, regression cases, or a release recommendation.",
    to: "hello@uncoil.dev",
    subject: FAILURE_MAIL_SUBJECT,
    href: FAILURE_MAIL_HREF,
    action: "Email the failure",
    featured: true,
  },
  {
    title: "Enterprise",
    line: "Architecture, security, procurement, and rollout planning.",
    body: "Architecture, security, procurement, and rollout planning.",
    to: "hello@uncoil.dev",
    subject: "Uncoil Enterprise inquiry",
    href: mail("hello@uncoil.dev", "Uncoil Enterprise inquiry"),
    action: "Email enterprise",
    featured: false,
  },
  {
    title: "Security",
    line: "Responsible disclosure and data-handling questions.",
    body: "Responsible disclosure and data-handling questions.",
    to: "security@uncoil.dev",
    subject: "Uncoil Security inquiry",
    href: mail("security@uncoil.dev", "Uncoil Security inquiry"),
    action: "Email security",
    featured: false,
  },
] as const;

/** What to have ready, each tied to the line of the failure email that asks for it. */
export const BRING = [
  ["The behavior", "What the agent did that it should not have, in one or two sentences.", "Failure symptom:"],
  ["The consequence", "What it cost a customer or your engineers.", "What it cost:"],
  ["The stack", "Runtime, framework and model provider.", "Framework or stack:"],
  ["The evidence", "Sanitized staging traces or logs, if you have them.", "Sanitized staging evidence available:"],
] as const;

/** What the emailed answer does and does not include. */
export const IN_ANSWER = [
  "Whether Uncoil can help with the failure.",
  "The sanitized evidence it would need.",
] as const;
export const NOT_IN_ANSWER = ["A full investigation", "Regression cases", "A release recommendation"] as const;
