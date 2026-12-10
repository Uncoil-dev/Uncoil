import type { Mark } from "@/components/marketing/home/paper";

/** The startups page's own drafting marks, one set per light section, none shared with the homepage. */
export const MARKS = {
  /** A ruler and a cut corner beside the plan questions. */
  fullPlan: [
    { kind: "ruler", top: "calc(100% - 40px)", left: "4%", w: 200, strong: true },
    { kind: "notch", top: "70%", left: "-6%", w: 180 },
  ],
  /** Nested frames and a stepped bracket round the three program tiles. */
  programs: [
    { kind: "frames", top: "4%", left: "86%", w: 240 },
    { kind: "bracket", top: "38%", left: "calc(100% - 64px)", w: 48, strong: true },
    { kind: "spans", top: "calc(100% - 90px)", left: "4%", w: 170, strong: true },
  ],
  /** The closing: a fan from the top right, crop marks and a hatched strip. */
  startNow: [
    { kind: "fan", top: "-10%", left: "84%", w: 300, flip: true },
    { kind: "crop", top: "8%", left: "3%", w: 150, strong: true },
    { kind: "hatch", top: "calc(100% - 70px)", left: "50%", w: 420, strong: true },
  ],
} satisfies Record<string, readonly Mark[]>;
