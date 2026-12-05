export type RoadmapStage = { status: string; code: string; title: string; items: readonly string[] };

/** The public roadmap, in the order it is read: what works, what is moving, what is planned. */
export const roadmapStages: readonly RoadmapStage[] = [
  { status: "Shipped", code: "NOW", title: "Observe, evaluate and control the runs you have today", items: ["Trace and run inspection", "Sessions and multi-agent trace maps", "Trace search and saved views", "Cost, model, and tool analytics", "Project reports and Slack alerts", "Runtime retry, fallback, latency, and cost policies", "Python and TypeScript instrumentation", "OpenTelemetry ingestion", "Payload redaction and plan-based retention", "Public service status page", "Datasets and experiments", "Rule, LLM-judge, and human-review evaluators", "Prompt versions and playground", "Feedback and score capture", "Organization roles and audit logs", "EU/US data residency", "Self-hosting guide and Docker image"] },
  { status: "In progress", code: "NEXT", title: "Complete the operational foundation", items: ["Expanded provider and framework adapters", "Per-project redaction and retention controls", "Supported-limit reporting"] },
  { status: "Planned", code: "LATER", title: "Gate every release on evidence", items: ["CI regression checks", "Safe prompt rollback", "Score-driven alerts", "Provider health, routing, and policy templates"] },
];

/** The three rules that decide what moves up. */
export const roadmapRules = [
  ["Real failures first", "If a team shows us an agent failing in production, the thing that would have caught it jumps the queue."],
  ["Evidence over dates", "We publish direction, not promises. A date appears only once the work is far enough along to be honest about it."],
  ["Observe before enforce", "New controls ship as visibility first. Anything that can change production behavior arrives opt-in."],
] as const;
