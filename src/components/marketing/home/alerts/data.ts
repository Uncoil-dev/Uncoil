// Example alert data, taken from the demo project's alerts page and its failed order-status run,
// so every take tells the same story the real product shows.

export const RUN = {
  agent: "order-status",
  step: "lookup_order",
  error: "ValidationError",
  detail: "order_id 'ORD-69446' was not found for customer cust_97s1d",
} as const;

/** The four rules on the demo project's alerts page. */
export const RULES = [
  { name: "Refund tool failing", when: "issue_refund error rate", over: "5%", window: "15 min", to: "Slack #support-ops" },
  { name: "Error rate above 8%", when: "production error rate", over: "8%", window: "15 min", to: "Email · on-call" },
  { name: "Slow answers", when: "p95 latency", over: "12 s", window: "30 min", to: "Email · on-call" },
  { name: "Daily spend over $12", when: "total cost", over: "$12", window: "1 day", to: "Webhook · finance" },
] as const;

/** One alert from the demo project: it fired once and closed once. */
export const EPISODE = { rule: "Slow answers", fired: "11:53", resolved: "12:38", what: "p95 reached 14.2 s while a model was slow" } as const;

export const TRACE = { src: "/images/product-screens/trace-2.webp", w: 2000, h: 958 } as const;
/** Where the failed step sits in the trace picture, in percent. */
export const FAILED_STEP_BOX = { x: 0.2, y: 64.5, w: 53.4, h: 10.5 } as const;
