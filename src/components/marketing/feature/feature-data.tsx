import type { ReactNode } from "react";
import type { ProductFeatureSlug } from "@/lib/product-features";
import type { StageProps } from "@/components/marketing/pages/page-kit";
import { ChainStage, ControlStage, CostStage, EvalStage, FailureStage, ModelStage, ReportStage, ToolStage, TraceStage } from "@/components/marketing/pages/stages";
import type { DemoTab } from "@/components/marketing/pricing/pricing-proof";
import type { IconName } from "./feature-icons";
import type { SceneKind } from "./feature-scene";

type Item = readonly [title: string, body: string];

export type FeatureCopy = {
  /** Short name, as the menu and the links between features spell it. */
  name: string;
  headline: string;
  lead: string;
  scene: SceneKind;
  /** How to read the scene: what a mark stands for, the name of each of its seven steps, and the one step it points at with what happened there. */
  run: { key: string; steps: readonly string[]; hot?: readonly [index: number, note: string] };
  /** The demo screens that show this feature, the first one open. */
  demo: readonly DemoTab[];
  demoNote: string;
  /** The story of one bad run: a headline, three steps and the screen that plays them. */
  story: string;
  steps: readonly [Item, Item, Item];
  stage: (s: StageProps) => ReactNode;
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

const LOOP = [
  { label: "A customer flags an answer", note: "The run is already recorded, step by step." },
  { label: "The run becomes a test", note: "Added to a test set with the answer it should have given.", flag: true },
  { label: "The fix ships, and is watched", note: "The new prompt beat the old one on the same cases. Live runs are scored the same way." },
] as const;

export const FEATURES: Record<ProductFeatureSlug, FeatureCopy> = {
  "trace-viewer": {
    name: "Trace viewer",
    headline: "Every step of one run.",
    lead: "Open any run and see what your agent actually did: each model call, tool call and retry in order, with its time, cost and what went in and out.",
    scene: "trace",
    run: { key: "Each bar is how long a step took.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer is the slow step. It took longer than all the others together."] },
    demo: [TRACES, OVERVIEW],
    demoNote: "The real trace viewer on a sample support agent. Click any run to open it.",
    story: "From a wrong answer to the step that caused it.",
    steps: [
      ["Open the run", "Filter by release, model, cost or error and open the run the customer saw."],
      ["Find where it turned", "The first failed step is marked. What went in and what came out are right beside it."],
      ["Keep the proof", "Share the run, comment on the step, or add it to a test set so it can't come back quietly."],
    ],
    stage: (s) => <TraceStage {...s} />,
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
    lead: "Spend by day, run, model and tool, with retries and fallbacks counted on their own. Find the call that doubled the bill and open the run behind it.",
    scene: "cost",
    run: { key: "Each column is what a step cost.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer cost more than twice any other step."] },
    demo: [COSTS, TRACES],
    demoNote: "The real cost page on a sample support agent, down to the run behind each number.",
    story: "From a bigger bill to the reason.",
    steps: [
      ["Pick the days it jumped", "Start from the release or the week where spend changed, not an all-time average."],
      ["Rank what cost most", "Models, tools, retries and fallbacks side by side. A few of them are worth opening."],
      ["Open a run behind it", "See whether the cost was needed work, repeated work or a setting to change."],
    ],
    stage: (s) => <CostStage {...s} />,
    who: "For teams comparing models, chasing a cost jump or setting a budget for an agent in production.",
    inside: "A rising bill, turned into a short list.",
    items: [
      ["bars", "Spend over time", "Daily spend and tokens for any date range, with the runs behind every bar."],
      ["chip", "Cost per model", "Calls, speed and total cost for each model, so an expensive default stands out."],
      ["wrench", "Cost per tool", "Tool activity next to model usage, for agents where outside calls take most of the time."],
      ["retry", "Retries on their own", "What retries and fallbacks cost is kept apart from the first attempt."],
    ],
  },
  "tool-calls": {
    name: "Tool calls",
    headline: "Every action, inspectable.",
    lead: "See which tool the agent picked, what it sent, what came back and how long it took. Tell a bad decision from a broken integration in one look.",
    scene: "tools",
    run: { key: "Each socket is a tool the agent called.", steps: ["Plan", "Look up order", "Decide", "Issue refund", "Decide", "Send email", "Reply"], hot: [3, "Issue refund was rejected: the agent sent bad arguments."] },
    demo: [TRACES, OVERVIEW],
    demoNote: "Open a run in the sample project and click any tool step to see what it sent and got back.",
    story: "Was it the agent or the tool?",
    steps: [
      ["Start from the bad result", "Open the run behind the wrong, half-finished or late answer."],
      ["Check the pick and the call", "Did the agent choose the wrong tool, send bad arguments or get a bad reply?"],
      ["Add a check that stays", "Turn the fix into a test, so the same mistake is caught before the next release."],
    ],
    stage: (s) => <ToolStage {...s} />,
    who: "For teams running agents that search, query databases, browse, call APIs or run internal functions.",
    inside: "Know which side got it wrong.",
    items: [
      ["payload", "Arguments and results", "What each call sent and what it got back, inside the run it belongs to."],
      ["clock", "Slow and failed calls", "Find calls that were slow, failed or repeated, and compare them with the rest of the run."],
      ["split", "A summary per tool", "Activity by tool name shows the noisy integrations and the ones behind cost or delay."],
      ["link", "What chose it, what used it", "See the model call that picked the tool and the answer built on its result."],
    ],
  },
  "llm-calls": {
    name: "LLM calls",
    headline: "Model behavior you can measure.",
    lead: "Every model call with its model, prompt, tokens, speed, time to first token and cost. Compare calls inside the real run, not only the final answer.",
    scene: "models",
    run: { key: "Each stack is the tokens a model call wrote.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer wrote three times the tokens of any other call."] },
    demo: [TRACES, COSTS],
    demoNote: "Open a run in the sample project and click a model step for its prompt, tokens and cost.",
    story: "Judge the call, not just the answer.",
    steps: [
      ["Find the call", "Open the run and pick the model step that made the decision or wrote the reply."],
      ["Look at the whole call", "Prompt, tokens in and out, speed, cost and retries, all in one place."],
      ["Test the other option", "Score a new prompt or model on the same cases before you switch."],
    ],
    stage: (s) => <ModelStage {...s} />,
    who: "For teams routing between models, tuning prompts or tracking down quality and speed call by call.",
    inside: "Find the call that changed things.",
    items: [
      ["chip", "Which model ran", "The model is saved on every step, so routing and fallbacks can be checked against what happened."],
      ["tokens", "Tokens in and out", "Counted on each call and added up into the total for the run."],
      ["clock", "Speed and first token", "Total time and time to first token, kept apart for when streaming feel matters."],
      ["flag", "Prompt and release", "Compare how a model behaves across prompts, environments and releases."],
    ],
  },
  failures: {
    name: "Failure analysis",
    headline: "Find the first crack.",
    lead: "Errors, retry storms, slow runs and fallbacks, tied to the run behind them. Get the alert, open the run and land on the step where it first went wrong.",
    scene: "failures",
    run: { key: "The run stops at the step that broke.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer failed with a timeout. The last two steps never ran."] },
    demo: [ALERTS, TRACES],
    demoNote: "The real alerts page on a sample support agent. Every alert opens the runs behind it.",
    story: "Failures start earlier than they show.",
    steps: [
      ["Get the alert", "It names the rule, the number that crossed its limit and links straight to it in Uncoil."],
      ["Walk the run back", "Open the run, jump to the first error and look at the retries and what came before."],
      ["Stop it coming back", "Fix the code or the limits, then add a test and watch the next release."],
    ],
    stage: (s) => <FailureStage {...s} />,
    who: "For whoever is on call, and anyone who owns how an agent behaves when things go wrong.",
    inside: "From an alert to a cause in minutes.",
    items: [
      ["error", "The step that failed", "The step, its error message and the stack, inside the whole run and not as one red status."],
      ["retry", "Every retry counted", "Repeated work and attempts that ran out are plain to see."],
      ["clock", "Slow or dead", "Run time and time to first token tell a stall from a hard failure."],
      ["bell", "Alerts in Slack", "Project alerts go to your Slack channel and lead back to the runs behind them."],
    ],
  },
  reports: {
    name: "Project reports",
    headline: "The whole project, on one page.",
    lead: "A clean, print-ready summary of runs, spend, failures, models and tools for any project. Built from the same data your engineers look at, so the numbers match.",
    scene: "reports",
    run: { key: "Each page is one part of the report.", steps: ["Runs", "Spend", "Failures", "Models", "Tools", "Alerts", "Print"] },
    demo: [OVERVIEW, COSTS],
    demoNote: "The numbers a report is built from, live on a sample support agent.",
    story: "A review packet that builds itself.",
    steps: [
      ["Pick the project", "Open the report from the project you want to review."],
      ["Read the summary", "Totals and breakdowns, checked against what the meeting needs to know."],
      ["Print or save", "Print it from the browser or save it as a PDF for the record."],
    ],
    stage: (s) => <ReportStage {...s} />,
    who: "For engineering leads, product owners and review meetings that need a steady account of a project.",
    inside: "The numbers, without the dashboard tour.",
    items: [
      ["sheet", "Project totals", "Runs, cost and failures in one clear snapshot."],
      ["split", "Models and tools", "Where the work and the spend pile up, with no spreadsheet export first."],
      ["error", "Failures with proof", "Failed runs come with their context, so the summary stays tied to real incidents."],
      ["printer", "Made to print", "A layout built for paper and PDF, not a screenshot of a dashboard."],
    ],
  },
  "runtime-control": {
    name: "Runtime control",
    headline: "Limits you chose on purpose.",
    lead: "Set cost ceilings per run and per day, a time budget, an ordered list of fallback models and a retry rule. Watch what the limits would do first, then switch them on.",
    scene: "control",
    run: { key: "Each column is what a step cost. The dashed line is your limit.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer hit the $0.25 limit and was stopped there."] },
    demo: [COSTS, TRACES],
    demoNote: "The spend your limits would watch, live on a sample support agent.",
    story: "Watch the limit before it bites.",
    steps: [
      ["Measure a normal day", "Look at ordinary and worst-case runs before you pick a number."],
      ["Watch, don't block", "In observe mode retries and fallbacks run and are recorded, but nothing is stopped at the ceiling."],
      ["Switch it on", "Enforce the limits, then keep an eye on fallbacks, retries, speed and failures."],
    ],
    stage: (s) => <ControlStage {...s} />,
    who: "For platform teams that want the same guardrails on every run without burying them in app code.",
    inside: "Limits and recovery, decided by you.",
    items: [
      ["eye", "Watch first, then enforce", "Try a rule without blocking any run, and enforce it once you trust the numbers."],
      ["ceiling", "Cost ceilings", "A limit per run and a limit per day."],
      ["fallback", "Fallback order", "Name the models to fall back to, in order, instead of leaving it to the provider."],
      ["retry", "Retries and time budget", "How many attempts, how long to wait between them, which errors to retry and how long a run may take."],
    ],
  },
  "evaluation-engine": {
    name: "Evaluation engine",
    headline: "Quality you can repeat.",
    lead: "Build test sets from real runs, score them with code checks or a model as judge, and score live traffic the same way. Know a change is better before it ships.",
    scene: "evaluation",
    run: { key: "Each board is one check on a step.", steps: ["Start", "Plan", "Search docs", "Read results", "Write answer", "Check", "Reply"], hot: [4, "Write answer failed the check: the answer was not in the docs."] },
    demo: [["Evaluators", "/demo/project/evaluators"], ["Datasets", "/demo/project/datasets"], ["Scores", "/demo/project/scores"]],
    demoNote: "Evaluators, test sets and scores on a sample support agent.",
    story: "Test it, then watch it live.",
    steps: [
      ["Say what good looks like", "Pick examples and the answers you expect for the behavior you care about."],
      ["Run and read", "Score every case, compare the totals and open any failure with its explanation."],
      ["Watch production", "Score a sample of live runs and get an alert when the scores slip."],
    ],
    stage: (s) => <EvalStage {...s} />,
    who: "For teams checking a prompt, model, retrieval or workflow change before and after it ships.",
    inside: "A record you can rerun, not a gut feeling.",
    items: [
      ["dataset", "Test sets with versions", "Inputs, expected answers and real runs from production, kept as versions."],
      ["check", "Checks in code or by a model", "Each one returns a number, a yes or no, a label or text, with its reasoning."],
      ["flask", "Before release and live", "The same checks run over a test set and over live runs."],
      ["bubble", "Review and alerts", "Failed cases queue up for a person to label, and alerts fire when scores cross a line."],
    ],
  },
  lifecycle: {
    name: "Lifecycle",
    headline: "From a bad run to a better release.",
    lead: "Runs, test sets, prompts, experiments and release checks live in one place, so what production shows you feeds straight into the next change.",
    scene: "lifecycle",
    run: { key: "Each box hands on to the next, and the last goes back to the first.", steps: ["Run", "Flag it", "Test set", "Fix", "Score", "Release", "Watch"] },
    demo: [OVERVIEW, TRACES, ["Datasets", "/demo/project/datasets"], ["Experiments", "/demo/project/experiments"]],
    demoNote: "Runs, test sets and experiments side by side on a sample support agent.",
    story: "One bad run, all the way round.",
    steps: [
      ["Production shows a case", "A run, a session, a user signal or an alert points at behavior worth fixing."],
      ["The case becomes a test", "Add it to a test set, say what should have happened, and score the candidate fixes."],
      ["The release stays in view", "Live runs carry the release, so what shipped is compared with what was tested."],
    ],
    stage: (s) => <ChainStage {...s} rows={LOOP} title="support agent · release 2.15" flagTag="new test" />,
    who: "For AI product teams doing debugging, prompt work, testing and release decisions together.",
    inside: "A loop that closes.",
    items: [
      ["eye", "Observe", "Runs, sessions, model and tool steps, cost, speed, errors and feedback, with environment and release."],
      ["dataset", "Curate", "Promote real cases from production into test sets with the answers you expect."],
      ["flask", "Experiment", "Run prompt or model candidates over the same cases and score them the same way."],
      ["flag", "Release and watch", "Use the scores to decide, then watch the new release against live quality."],
    ],
  },
};
