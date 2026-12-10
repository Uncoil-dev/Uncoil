type Box = { x: number; y: number; w: number; h: number };

/** The real product screen that shows an answer, cut to the part that matters and framed where the answer points. */
export type AnswerScreen = {
  src: string;
  w: number;
  h: number;
  crop: Box;
  mark?: Box;
  alt: string;
  /** One line under the picture saying what it shows. */
  caption: string;
};

const DIR = "/images/product-screens";

/**
 * Screens from the demo project, one per answer that has a screen to show. Answers about plans,
 * retention and where data sits have no screen that proves them, so they get none.
 */
export const answerScreens: Record<string, AnswerScreen> = {
  "prompt-tracing-for-ai-workflows": {
    src: `${DIR}/trace-2.webp`,
    w: 2000,
    h: 958,
    crop: { x: 0, y: 0, w: 2000, h: 958 },
    mark: { x: 1084, y: 360, w: 896, h: 220 },
    alt: "A failed run open in Uncoil: the step tree on the left and the failed step's error on the right",
    caption: "A bad run opened: the step that failed, with its error and input",
  },
  "alert-when-ai-agent-spends-too-much": {
    src: `${DIR}/alerts-2.webp`,
    w: 2000,
    h: 952,
    crop: { x: 0, y: 0, w: 1300, h: 450 },
    mark: { x: 30, y: 384, w: 1268, h: 54 },
    alt: "Alerts page of the Uncoil demo project, with a rule for total cost over $12 per day",
    caption: "Alerts page: a daily spend rule next to the error and latency rules",
  },
  "free-open-source-ai-agent-monitoring": {
    src: `${DIR}/tracing-2.webp`,
    w: 2000,
    h: 985,
    crop: { x: 0, y: 0, w: 2000, h: 985 },
    alt: "Tracing page of the Uncoil demo project: filters, run counts, a runs chart and grouped errors",
    caption: "Tracing page: the same screens on the free plan and when you run it yourself",
  },
  "see-what-your-coding-agent-did": {
    src: `${DIR}/trace-2.webp`,
    w: 2000,
    h: 958,
    crop: { x: 0, y: 0, w: 2000, h: 958 },
    mark: { x: 8, y: 392, w: 1040, h: 380 },
    alt: "One traced run in Uncoil: each model and tool call as a step with its time, cost and error",
    caption: "A traced run: every model and tool call as a step, with its time, cost and error",
  },
  "trace-a-multi-agent-system": {
    src: `${DIR}/trace-graph-4x.webp`,
    w: 2524,
    h: 1380,
    crop: { x: 500, y: 580, w: 1500, h: 800 },
    mark: { x: 784, y: 846, w: 340, h: 120 },
    alt: "Trace graph in Uncoil: the run's steps as connected boxes, with the failed call marked",
    caption: "Trace graph: which step called which, and where it failed",
  },
  "trace-llm-calls-without-a-proxy": {
    src: `${DIR}/trace-timeline-4x.webp`,
    w: 2524,
    h: 1380,
    crop: { x: 0, y: 570, w: 2524, h: 670 },
    mark: { x: 6, y: 772, w: 2512, h: 112 },
    alt: "Trace timeline in Uncoil: each model call recorded with its duration and cost",
    caption: "Timeline: each model call recorded after it ran, with its time and cost",
  },
};

export function answerScreen(slug: string): AnswerScreen | undefined {
  return answerScreens[slug];
}
