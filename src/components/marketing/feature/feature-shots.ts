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
const src = (slug: ProductFeatureSlug) => `/images/product-screens/feature-${slug}-2.webp`;

export const SHOTS: Record<ProductFeatureSlug, FeatureShot> = {
  "trace-viewer": {
    src: "/images/product-screens/feature-trace-viewer-3.webp",
    alt: "A failed run of a refund agent in Uncoil's trace viewer: the steps on a timeline, the failed refund call marked, and its error beside it.",
    ...TRACE,
    line: "One failed run of a sample refund agent, as the trace viewer shows it.",
    notes: [
      ["Every step on a clock", "Each model and tool call in order, with how long it took and what it cost.", [{ x: 0, y: 274, w: 630, h: 186 }]],
      ["The failure, marked", "The first failed step is flagged at the top and in the run, with a fix to hand to your coding agent.", [{ x: 5, y: 72, w: 1168, h: 65 }, { x: 0, y: 409, w: 630, h: 26 }]],
      ["What went wrong", "The error and the input that caused it sit right beside the step. No log search.", [{ x: 638, y: 222, w: 532, h: 270 }]],
    ],
  },
  "cost-dashboard": {
    src: src("cost-dashboard"),
    alt: "The Costs page in Uncoil: spend per day for 30 days, then spend by model and by agent.",
    ...COSTS,
    line: "The cost page of a sample support agent over 30 days.",
    notes: [
      ["Pick the days it jumped", "Spend per day for the range you pick, split by model.", [COST_DAY]],
      ["Rank what cost most", "Calls, tokens and spend for each model, biggest first.", [BY_MODEL]],
      ["Find who spends it", "Spend per agent and per run, so a costly agent stands out.", [{ x: 612, y: 332, w: 580, h: 266 }]],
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
      ["Errors, grouped", "Alike errors fold into one group, with the runs and users it hit and the release it started in.", [{ x: 16, y: 301, w: 952, h: 147 }]],
      ["A likely fix", "Common errors carry a likely fix, and one button asks why runs are failing.", [{ x: 29, y: 272, w: 126, h: 22 }, { x: 75, y: 361, w: 682, h: 52 }]],
    ],
  },
  "runtime-control": {
    src: src("cost-dashboard"),
    alt: "The Costs page in Uncoil: cost per run and per day, spend per day and spend by model.",
    ...COSTS,
    line: "Before you set a limit, read what normal spend looks like.",
    notes: [
      ["Price one run", "Cost per run and per day: the numbers to set your cap against.", [{ x: 252, y: 16, w: 469, h: 87 }]],
      ["Measure a normal day", "Daily spend and its peak show what is usual and what is not.", [COST_DAY]],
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
};
