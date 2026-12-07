// Example data for the verify-the-fix takes. The prompt is what the trace viewer's "Copy fix prompt"
// button builds (src/lib/fix-prompt.ts) for the demo run's lookup_order failure. The week numbers
// match the Comparisons page screenshot (comparisons-2.webp): the week before release v1.5.0 against
// the week after it.

export const RUN = "run_dd4a324f4c8d";
export const RELEASE = { before: "v1.4.0", after: "v1.5.0" } as const;

export const PROMPT = `An AI agent run failed. Find the cause in this codebase and fix it.

What broke: \`lookup_order\` returned nothing, and the model carried on as if it had an answer, which is where the run went wrong.

## First failing step
lookup_order (tool)

## Error
ValidationError: order_id 'ORD-69446' was not found for customer cust_97s1d.

## Input to the failing step
{"order_id":"ORD-69446","customer_id":"cust_97s1d"}

## Stack trace
    at lookup_order (agent/tools/lookup_order.ts:27)

## What to do
Locate the code that runs this step, explain the root cause in one or two sentences, then make the smallest fix and add a test that would have caught it.`;

/** Week before the release against the week after, as the Comparisons page shows them. */
export const WEEK = [
  { label: "Failed runs", before: "7.0%", after: "0.7%", note: "83 of 1.2K, then 9 of 1.3K" },
  { label: "Cost per run", before: "$0.00334", after: "$0.00241", note: "$3.07 for the week, from $3.96" },
  { label: "Slowest 5% of runs", before: "4.80 s", after: "3.10 s", note: "p95 time per run" },
] as const;

/** Failed runs per day, seven days either side of the release; they add up to 83 and 9. */
export const DAILY = [11, 13, 12, 10, 14, 11, 12, 2, 1, 1, 2, 1, 1, 1] as const;
export const DAYS = ["Nov 23", "24", "25", "26", "27", "28", "29", "Nov 30", "Dec 1", "2", "3", "4", "5", "6"] as const;

export const SHOTS = {
  compare: { src: "/images/product-screens/comparisons-2.webp", w: 2400, h: 946, alt: "The Comparisons page, this week against last: cost $3.07 against $3.96, failures 0.7% against 7.0%, median speed unchanged, with bar charts for each and a table of traces, tokens and the slowest 5%." },
  groupsBefore: { src: "/images/product-screens/error-groups-before-2.webp", w: 1936, h: 592, alt: "Error groups before the fix: lookup_order ValidationError, 83 errors, open, started in v1.4.0, with Suggest a fix and Resolve buttons." },
  groupsAfter: { src: "/images/product-screens/error-groups-after-2.webp", w: 1936, h: 592, alt: "Error groups after v1.5.0: lookup_order ValidationError marked Resolved; two small new groups, a search_docs timeout and a get_customer not found." },
} as const;
