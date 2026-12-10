export const FIT_CALL_SUBJECT = "Agent Failure Fit Call";

export const FIT_CALL_BODY = `Hi Uncoil,

I would like to book a 20-minute Agent Failure Fit Call.

Agent use case:
Failure symptom:
What it cost:
Framework or stack:
Sanitized staging evidence available:
Preferred times and timezone:`;

const mail = (to: string, subject: string, body?: string) =>
  `mailto:${to}?subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ""}`;

export const FIT_CALL_HREF = mail("hello@uncoil.dev", FIT_CALL_SUBJECT, FIT_CALL_BODY);

/** The three inboxes, each with the address and subject its button pre-fills. */
export const ROUTES = [
  {
    title: "Agent Failure Fit Call",
    line: "Free, 20 minutes. Bring one failure and we tell you whether we can investigate it.",
    body: "A free 20-minute qualification call. Bring the symptom and your stack; we decide whether Uncoil can investigate it, what sanitized evidence is required, and whether the paid review fits. The call does not include written findings, regression cases, or a release recommendation.",
    to: "hello@uncoil.dev",
    subject: FIT_CALL_SUBJECT,
    href: FIT_CALL_HREF,
    action: "Book the fit call",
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

/** What to have ready, each tied to the line of the fit call email that asks for it. */
export const BRING = [
  ["The behavior", "What the agent did that it should not have, in one or two sentences.", "Failure symptom:"],
  ["The consequence", "What it cost a customer or your engineers.", "What it cost:"],
  ["The stack", "Runtime, framework and model provider.", "Framework or stack:"],
  ["The evidence", "Sanitized staging traces or logs, if you have them.", "Sanitized staging evidence available:"],
] as const;

/** What the fit call does and does not include, from the fit call route's own terms. */
export const ON_CALL = [
  "We decide whether Uncoil can investigate the failure.",
  "We name the sanitized evidence it would need.",
  "We tell you whether the paid review fits.",
] as const;
export const NOT_ON_CALL = ["Written findings", "Regression cases", "A release recommendation"] as const;
