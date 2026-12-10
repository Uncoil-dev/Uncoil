import type { ProductFeatureSlug } from "@/lib/product-features";

/** A part of a picture, in the picture's own 1x pixels. */
export type Box = { x: number; y: number; w: number; h: number };
/** One note on the picture: its title, one plain sentence and the part (or two parts) it frames. */
export type Note = readonly [title: string, body: string, frames: readonly [Box] | readonly [Box, Box]];

export type FeatureShot = {
  /** A real screen of the live demo, captured at twice its 1x size so its text stays sharp. */
  src: string;
  alt: string;
  /** The picture's 1x size; every box is in these pixels. */
  w: number;
  h: number;
  /** One plain sentence saying what the picture is. */
  line: string;
  notes: readonly [Note, Note, Note];
};

const TRACE = { w: 1179, h: 640 };
const COSTS = { w: 1208, h: 620 };
const COST_DAY: Box = { x: 16, y: 120, w: 1176, h: 196 };
const BY_MODEL: Box = { x: 16, y: 332, w: 580, h: 266 };
const src = (slug: ProductFeatureSlug) => `/images/product-screens/feature-${slug}.webp`;

export const SHOTS: Record<ProductFeatureSlug, FeatureShot> = {
  "trace-viewer": {
    src: src("trace-viewer"),
    alt: "A failed run of a refund agent in Uncoil's trace viewer: the steps on a timeline, the failed model call marked, and its error beside it.",
    ...TRACE,
    line: "One failed run of a sample refund agent, as the trace viewer shows it.",
    notes: [
      ["Every step on a clock", "Each model and tool call in order, with how long it took and what it cost.", [{ x: 0, y: 288, w: 630, h: 193 }]],
      ["The failure, marked", "The first failed step is flagged at the top and in the run, with a fix to hand to your coding agent.", [{ x: 5, y: 105, w: 1168, h: 37 }, { x: 0, y: 424, w: 630, h: 28 }]],
      ["What went wrong", "The error and what went in sit right beside the step. No log search.", [{ x: 647, y: 266, w: 516, h: 162 }]],
    ],
  },
  "cost-dashboard": {
    src: src("cost-dashboard"),
    alt: "The Costs page in Uncoil: spend per day for 30 days, then spend by model and by agent.",
    ...COSTS,
    line: "The cost page of a sample support agent over 30 days.",
    notes: [
      ["Pick the days it jumped", "Spend per day for 7, 30 or 90 days, with the peak marked.", [COST_DAY]],
      ["Rank what cost most", "Calls, tokens and spend for each model, biggest first.", [BY_MODEL]],
      ["Find who spends it", "Spend per agent and per run, so a costly agent stands out.", [{ x: 612, y: 332, w: 580, h: 266 }]],
    ],
  },
  "tool-calls": {
    src: src("tool-calls"),
    alt: "A refund agent's run in Uncoil with its issue_refund tool call open: the arguments it sent and the timeout it got back.",
    ...TRACE,
    line: "A refund tool that timed out, opened from the run that called it.",
    notes: [
      ["Start from the bad result", "The failed tool call is named at the top of the run, with its error.", [{ x: 5, y: 106, w: 1168, h: 34 }]],
      ["Check what it sent", "The arguments the agent passed, exactly as sent.", [{ x: 646, y: 418, w: 518, h: 152 }]],
      ["See what came back", "The tool's reply or its error, and how long the agent waited for it.", [{ x: 646, y: 243, w: 518, h: 161 }, { x: 1, y: 490, w: 630, h: 45 }]],
    ],
  },
  "llm-calls": {
    src: src("llm-calls"),
    alt: "One model call open in Uncoil: its row in the run with time, cost and tokens, and the full prompt it was given.",
    ...TRACE,
    line: "One model call inside a refund agent's run, opened.",
    notes: [
      ["Find the call", "Each model step shows its time, cost, share of the run and tokens.", [{ x: 1, y: 402, w: 630, h: 46 }]],
      ["Read the whole prompt", "System prompt, user message and tool results, as the model got them.", [{ x: 646, y: 268, w: 518, h: 272 }]],
      ["Watch the context grow", "Input tokens across the run's model calls, with a call that jumped marked.", [{ x: 5, y: 150, w: 620, h: 58 }]],
    ],
  },
  failures: {
    src: src("failures"),
    alt: "The Tracing page in Uncoil: error rate, traces over time with failures stacked, and error groups with a likely fix each.",
    w: 984,
    h: 540,
    line: "The tracing page of a sample project, with what failed pulled to the top.",
    notes: [
      ["See the jump", "Error rate and failed runs over time, failures stacked on top.", [{ x: 153, y: 10, w: 135, h: 73 }, { x: 16, y: 118, w: 952, h: 101 }]],
      ["Errors, grouped", "Alike errors fold into one group, with the runs and users it hit and the release it started in.", [{ x: 16, y: 300, w: 952, h: 113 }]],
      ["A likely fix", "Each group carries a likely fix, and one button asks why runs are failing.", [{ x: 29, y: 272, w: 126, h: 22 }, { x: 75, y: 362, w: 670, h: 44 }]],
    ],
  },
  reports: {
    src: src("reports"),
    alt: "A sample project's home page in Uncoil: totals against the week before, traces over time, the most common errors and releases.",
    w: 1208,
    h: 760,
    line: "The numbers a report is built from, on a sample project's home page.",
    notes: [
      ["Project totals", "Runs, error rate, speed, spend and tokens, against the week before.", [{ x: 16, y: 15, w: 1176, h: 89 }]],
      ["Failures with proof", "The most common errors, each linked to the runs behind it.", [{ x: 16, y: 466, w: 580, h: 280 }]],
      ["Releases side by side", "Runs, error rate and speed for each release.", [{ x: 612, y: 466, w: 580, h: 280 }]],
    ],
  },
  "runtime-control": {
    src: src("cost-dashboard"),
    alt: "The Costs page in Uncoil: cost per run and per day, spend per day and spend by model.",
    ...COSTS,
    line: "Before you set a limit, read what normal spend looks like.",
    notes: [
      ["Price one run", "Cost per run and per day: the numbers your ceilings are set against.", [{ x: 252, y: 16, w: 469, h: 87 }]],
      ["Measure a normal day", "Daily spend and its peak show where a daily ceiling would sit.", [COST_DAY]],
      ["Pick the fallback order", "Spend per model shows which cheaper model to fall back to.", [BY_MODEL]],
    ],
  },
  "evaluation-engine": {
    src: src("evaluation-engine"),
    alt: "Three panels from a sample project in Uncoil: test sets built from production runs, experiments comparing two versions, and evaluators scoring live runs.",
    w: 1212,
    h: 591,
    line: "Test sets, experiments and live checks from a sample project.",
    notes: [
      ["Say what good looks like", "Test sets of real inputs with the answers you expect, built from production runs.", [{ x: 13, y: 13, w: 1186, h: 172 }]],
      ["Compare two versions", "Run a test set through both and compare quality, cost and speed.", [{ x: 13, y: 193, w: 1186, h: 172 }]],
      ["Watch production", "Checks score new live runs as they arrive.", [{ x: 13, y: 373, w: 1186, h: 205 }]],
    ],
  },
  lifecycle: {
    src: src("lifecycle"),
    alt: "Three panels from a sample project in Uncoil: a release that made refunds time out, a test set built from failed refund runs, and the two releases compared.",
    w: 1212,
    h: 522,
    line: "One incident in a sample project, from the release that broke to the test set built from it.",
    notes: [
      ["Production shows a case", "A release made refunds time out. The failing runs are one click away.", [{ x: 13, y: 13, w: 1186, h: 174 }]],
      ["The case becomes a test", "Failed runs go into a test set with the answer they should have given.", [{ x: 13, y: 195, w: 1186, h: 172 }]],
      ["The release stays in view", "Live runs carry the release, so what shipped is compared with the one before.", [{ x: 13, y: 375, w: 590, h: 134 }]],
    ],
  },
};
