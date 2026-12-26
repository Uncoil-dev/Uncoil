import type { ProductFeatureSlug } from "@/lib/product-features";
import type { DemoTab } from "@/components/marketing/pricing/pricing-proof";
import type { IconName } from "./feature-icons";

type Item = readonly [title: string, body: string];

export type FeatureCopy = {
  /** Short name, as the menu and the links between features spell it. */
  name: string;
  headline: string;
  lead: string;
  /** One run drawn as seven steps: what the strip shows, the name of each step, and the one step it points at with what happened there. */
  run: { key: string; steps: readonly string[]; hot?: readonly [index: number, note: string] };
  /** The demo screens that show this feature, the first one open. */
  demo: readonly DemoTab[];
  /** The headline over the real screen and its three notes. */
  story: string;
  /** Who gets the most out of it. */
  who: string;
  /** What is inside: a headline and four things, each with its own icon. */
  inside: string;
  items: readonly [readonly [IconName, ...Item], readonly [IconName, ...Item], readonly [IconName, ...Item], readonly [IconName, ...Item]];
};

const TRACES: DemoTab = ["Traces", "/demo/project/tracing"];
const COSTS: DemoTab = ["Costs", "/demo/project/costs"];
const ALERTS: DemoTab = ["Alerts", "/demo/project/alerts"];
const OVERVIEW: DemoTab = ["Overview", "/demo/project"];

export const FEATURES: Record<ProductFeatureSlug, FeatureCopy> = {
  "trace-viewer": {
    name: "Trace viewer",
    headline: "Every step of one run.",
    lead: "Open any run and see what your agent actually did: each model call, tool call and retry in order, with its time, cost and what went in and out.",
    run: { key: "Each bar is how long a step took.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer is the slow step. It took longer than all the others together."] },
    demo: [TRACES, OVERVIEW],
    story: "From a wrong answer to the steps behind it.",
    who: "For engineers chasing a wrong answer, a slow run, a tool that misbehaved or a release that made things worse.",
    inside: "Stop reading logs. Read the run.",
    items: [
      ["timeline", "Steps inside steps", "Loops, handoffs and work done in parallel read as a timeline or a graph, not a flat list."],
      ["payload", "What went in and out", "Inputs and outputs sit next to the model, tool, time, tokens and cost of the same step."],
      ["error", "Straight to the failure", "Jump to the first failed step and still see everything that led up to it."],
      ["gauge", "Scores on the run", "Evaluator scores and user feedback show on the run itself, not in a separate report."],
    ],
  },
  "cost-dashboard": {
    name: "Cost dashboard",
    headline: "Know where the money went.",
    lead: "Spend by day, model, tool, agent and user. Find the call that doubled the bill and open the run behind it.",
    run: { key: "Each column is what a step cost.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer cost more than twice any other step."] },
    demo: [COSTS, TRACES],
    story: "From a bigger bill to the reason.",
    who: "For teams comparing models, chasing a cost jump or setting a budget for an agent in production.",
    inside: "A rising bill, turned into a short list.",
    items: [
      ["bars", "Spend over time", "Spend per day for the range you pick, split by model, with the most expensive runs listed below."],
      ["chip", "Cost per model", "Calls, speed and total cost for each model, so an expensive default stands out."],
      ["wrench", "Cost per tool", "Tool activity next to model usage, for agents where outside calls take most of the time."],
      ["retry", "Repeated calls marked", "A run that calls a tool over and over with the same input and result says so at the top."],
    ],
  },
  failures: {
    name: "Failure analysis",
    headline: "Find the first crack.",
    lead: "Errors, retry storms, slow runs and fallbacks, tied to the run behind them. Get the alert, open the run and land on the first step that failed.",
    run: { key: "The run stops at the step that broke.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer failed with a timeout. The last two steps never ran."] },
    demo: [ALERTS, TRACES],
    story: "Failures start earlier than they show.",
    who: "For whoever is on call, and anyone who owns how an agent behaves when things go wrong.",
    inside: "From an alert to the failed step in minutes.",
    items: [
      ["error", "The step that failed", "The step and its error message, plus the stack from the TypeScript SDK or OpenTelemetry, inside the whole run and not as one red status."],
      ["retry", "Every retry counted", "Repeated work and attempts that ran out are plain to see."],
      ["clock", "Slow or dead", "Run time and time to first token tell a stall from a hard failure."],
      ["bell", "Alerts in Slack", "Project alerts go to your Slack channel and lead back to the runs behind them."],
    ],
  },
  "runtime-control": {
    name: "Runtime control",
    headline: "Limits you chose on purpose.",
    lead: "Set a cost cap per run, a time budget, an ordered list of fallback models and a retry rule. Watch what the limits would do first, then switch them on.",
    run: { key: "Each column is what a step cost. The dashed line is your limit.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer took the run to its $0.25 limit, so the next call is refused."] },
    demo: [COSTS, TRACES],
    story: "Watch the limit before it bites.",
    who: "For teams that want cost limits, retries and fallbacks without rebuilding them in each agent.",
    inside: "Limits and recovery, decided by you.",
    items: [
      ["eye", "Watch first, then enforce", "Try the cost cap with dryRun and your retry rules in observe mode, then switch them on."],
      ["ceiling", "Cost cap per run", "Spend Guard refuses the next call once a run reaches your dollar limit. It counts what your cost function returns."],
      ["fallback", "Fallback order", "Name the models to fall back to, in order, instead of leaving it to the provider."],
      ["retry", "Retries and time budget", "How many attempts, how long to wait between them, which errors to retry and how long each call may take."],
    ],
  },
  "evaluation-engine": {
    name: "Evaluation engine",
    headline: "Quality you can repeat.",
    lead: "Build test sets from real runs, score them with code checks or a model as judge, and score live traffic the same way. Know a change is better before it ships.",
    run: { key: "Each board is one check on a step.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer failed the check: the answer was not in the docs."] },
    demo: [["Evaluators", "/demo/project/evaluators"], ["Datasets", "/demo/project/datasets"], ["Scores", "/demo/project/scores"]],
    story: "Test it, then watch it live.",
    who: "For teams checking a prompt, model, retrieval or workflow change before and after it ships.",
    inside: "A record you can rerun, not a gut feeling.",
    items: [
      ["dataset", "Test sets with versions", "Inputs, expected answers and real runs from production, kept as versions."],
      ["check", "Checks in code or by a model", "Code checks pass or fail. A model judge can give pass or fail, or a number from 0 to 1, with its reasoning."],
      ["flask", "Before release and live", "The same checks run over a test set and over live runs."],
      ["bubble", "Review and alerts", "Failed cases queue up for a person to label, and an alert shows in the project when scores cross a line."],
    ],
  },
};
