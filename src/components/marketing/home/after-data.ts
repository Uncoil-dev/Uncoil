// "What you see after you sign up" and "Is this for me?": the copy for both sections, kept as data.
// Every line is grounded in the product pages it links to, the pricing plans and /how-we-work.

import { plans } from "../../../lib/pricing-plans.ts";

const [free, pro, team] = plans;

/** Three screens beyond the trace, each with the page that covers it. All figures are example data. */
export const SCREENS = [
  { id: "costs", title: "Where the money went", line: "Spend by model, by tool and by run, so the expensive step has a name.", href: "/product/cost-dashboard", more: "Cost dashboard" },
  { id: "alerts", title: "Hear about it first", line: `On ${pro.name}, alerts on failed runs, spend and slow runs, by email, Slack or Discord.`, href: "/docs/alerts", more: "Alerts" },
  { id: "errors", title: "One error, counted once", line: "Failures are grouped. Resolve a group, and it comes back tagged if it errors again.", href: "/product/failures", more: "Failure analysis" },
] as const;

/** Example week of spend, in whole dollars; the tall day is the one the eye should land on. */
export const SPEND = [3, 4, 3, 11, 4, 3, 2] as const;

export const FOR_YOU: readonly string[] = [
  "You build agents on OpenAI, Anthropic, LangChain, LangGraph or the Vercel AI SDK.",
  "You want to see the step that broke, not read a log from the bottom up.",
  `You want to buy it yourself. ${free.name} is $${free.monthly}, ${pro.name} $${pro.monthly} and ${team.name} $${team.monthly} a month, with no sales call.`,
  "You want the code in the open. It is MIT licensed, on GitHub.",
];

export const NOT_FOR_YOU: readonly string[] = [
  "You need a US region. Uncoil Cloud runs in the EU only for now.",
  "You need end-to-end EU residency. Queued events pass through a queue in the United States.",
  `You need traces kept longer than ${team.retention} without an Enterprise plan.`,
  "You want to monitor servers and databases. Uncoil reads agent runs: model calls, tool calls and retrievals.",
];

/** The same three questions, answered by a log file and by Uncoil. */
export const VERSUS: readonly (readonly [string, string, string])[] = [
  ["What you see first", "The last error", "The step that caused it"],
  ["What it cost", "Not in the log", "Per call and per run"],
  ["After the fix", "Run it and hope", "Both runs, side by side"],
];
