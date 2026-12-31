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
    src: `${DIR}/trace-4.webp`,
    w: 2000,
    h: 958,
    crop: { x: 0, y: 0, w: 2000, h: 958 },
    mark: { x: 1086, y: 371, w: 898, h: 161 },
    alt: "A failed run open in Uncoil: the step tree on the left and the failed step's error on the right",
    caption: "A bad run opened: the step that failed, with its error and its input",
  },
};

export function answerScreen(slug: string): AnswerScreen | undefined {
  return answerScreens[slug];
}
