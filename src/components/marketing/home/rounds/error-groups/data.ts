// The four busiest error groups in the demo project, in the order the real Error groups panel
// lists them (public/images/product-screens/error-groups-2.webp). The cause is read off the
// grouped message; the fix is an example of what Ask AI suggests for one run of the group.

export type Group = { tool: string; type: string; runs: number; message: string; cause: string; fix: string };

export const GROUPS: readonly Group[] = [
  {
    tool: "search_kb", type: "ConnectionError", runs: 480,
    message: "search_kb could not reach the knowledge index (connection reset by peer).",
    cause: "The help-article search drops its connection, so the agent answers with no articles to go on.",
    fix: "Retry search_kb once after a short wait. If it fails again, say you can't look it up right now instead of guessing.",
  },
  {
    tool: "lookup_order", type: "ValidationError", runs: 179,
    message: "order_id 'ORD-<n>' was not found for customer cust_<id>.",
    cause: "The agent sends an order number that doesn't belong to this customer, often one typed wrong.",
    fix: "Fetch the customer's own orders first, and ask which one they mean when the number doesn't match.",
  },
  {
    tool: "gpt-4.1", type: "RateLimitError", runs: 167,
    message: "429 Too Many Requests: rate limit reached for gpt-4.1 on tokens per minute.",
    cause: "Busy minutes send more tokens to gpt-4.1 than the account's per-minute limit allows.",
    fix: "Wait the time the error gives before retrying, and cap how many model calls run at once.",
  },
  {
    tool: "gpt-4.1-mini", type: "RateLimitError", runs: 167,
    message: "429 Too Many Requests: rate limit reached for gpt-4.1-mini on tokens per minute.",
    cause: "The small model hits its own per-minute limit in the same busy minutes.",
    fix: "Queue the quick classify calls so they spread out, or raise the limit with your model provider.",
  },
];

/** The real Error groups panel: picture size, and each group row's top and height in its pixels. */
export const PANEL = { src: "/images/product-screens/error-groups-2.webp", width: 1488, height: 824, rows: [68, 256, 444, 632], rowHeight: 188 } as const;
export const PANEL_ALT = "The Error groups panel in Uncoil: search_kb ConnectionError 480 traces, lookup_order ValidationError 179, gpt-4.1 RateLimitError 167, gpt-4.1-mini RateLimitError 167, each with Suggest a fix and Copy message buttons.";

/** Single failures as they arrive in a log, before grouping; `g` is the group each belongs to. */
export const RAW = [
  { g: 0, line: "ConnectionError search_kb could not reach the knowledge index (request 2cbf93e9)" },
  { g: 1, line: "ValidationError order_id 'ORD-64730' was not found for customer cust_8wh1a" },
  { g: 2, line: "RateLimitError 429 rate limit reached for gpt-4.1. Retry after 6s" },
  { g: 0, line: "ConnectionError search_kb could not reach the knowledge index (request 91d0a7c2)" },
  { g: 3, line: "RateLimitError 429 rate limit reached for gpt-4.1-mini. Retry after 4s" },
  { g: 1, line: "ValidationError order_id 'ORD-69446' was not found for customer cust_97s1d" },
  { g: 0, line: "ConnectionError search_kb could not reach the knowledge index (request 5e33b810)" },
  { g: 2, line: "RateLimitError 429 rate limit reached for gpt-4.1. Retry after 8s" },
  { g: 0, line: "ConnectionError search_kb could not reach the knowledge index (request c4a1f09e)" },
  { g: 3, line: "RateLimitError 429 rate limit reached for gpt-4.1-mini. Retry after 7s" },
  { g: 1, line: "ValidationError order_id 'ORD-61208' was not found for customer cust_43t9" },
  { g: 0, line: "ConnectionError search_kb could not reach the knowledge index (request 7b2e64d1)" },
] as const;
