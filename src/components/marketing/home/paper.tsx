import type { CSSProperties, ReactNode } from "react";

// The page ground below the hero: a slightly darker cream with a faint drafting grid, column
// guides on the edges of the text column and a few quiet drafting marks: a hatched staircase,
// quarter-circle arcs, a slanted band, a cut corner and a ruler. Ink only, at low strength.

/** A 12px grid with a stronger line every 96px, in ink at very low strength. */
export const GRID: CSSProperties = {
  backgroundColor: "#e7e5dd",
  backgroundImage: [
    "linear-gradient(rgba(9,9,9,0.042) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.042) 1px, transparent 1px)",
    "linear-gradient(rgba(9,9,9,0.018) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.018) 1px, transparent 1px)",
  ].join(","),
  backgroundSize: "96px 96px, 96px 96px, 12px 12px, 12px 12px",
  backgroundPosition: "center top",
  // Pinned to the screen, so the grid runs on unbroken from one light section into the next.
};

/**
 * The richer ground for a section whose paper shows in narrow margins: the same grid drawn a
 * little stronger, so it still reads at a glance between big panels.
 */
export const GRID_RICH: CSSProperties = {
  ...GRID,
  backgroundImage: [
    "linear-gradient(rgba(9,9,9,0.07) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.07) 1px, transparent 1px)",
    "linear-gradient(rgba(9,9,9,0.03) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.03) 1px, transparent 1px)",
  ].join(","),
};

/** Paper grain: fine ink noise, faint enough to feel rather than see, so a flat cream area never reads as empty. */
export const GRAIN: CSSProperties = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='1.1' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.035 0 0 0 0 0.035 0 0 0 0 0.035 0 0 0 0.12 -0.05'/></filter><rect width='180' height='180' filter='url(%23g)'/></svg>")`,
};

/**
 * The same drafting grid and grain on ink, drawn in cream, for the dark closing panel and the
 * footer. Pinned to the screen, so the lines run on unbroken from one dark section into the next.
 */
export const INK_GRID: CSSProperties = {
  backgroundColor: "#090909",
  backgroundImage: [
    "linear-gradient(rgba(236,234,227,0.055) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(236,234,227,0.055) 1px, transparent 1px)",
    "linear-gradient(rgba(236,234,227,0.022) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(236,234,227,0.022) 1px, transparent 1px)",
  ].join(","),
  backgroundSize: "96px 96px, 96px 96px, 12px 12px, 12px 12px",
  backgroundPosition: "center top",
};

/** Grain in cream, for the ink ground. */
export const INK_GRAIN: CSSProperties = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='1.1' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.93 0 0 0 0 0.92 0 0 0 0 0.89 0 0 0 0.09 -0.04'/></filter><rect width='180' height='180' filter='url(%23g)'/></svg>")`,
};

/** Diagonal line shading. Put it behind a block of text with `style={SHADE}`. */
export const SHADE: CSSProperties = {
  backgroundImage: "repeating-linear-gradient(135deg, rgba(9,9,9,0.08) 0 1px, transparent 1px 6px)",
};

type Kind = "steps" | "arcs" | "band" | "notch" | "ruler" | "fan" | "frames" | "plug" | "spans" | "crop" | "bracket" | "hatch" | "fault";
export type Mark = { kind: Kind; top: string; left: string; w: number; flip?: boolean; strong?: boolean };
/** Placed down the page: top in percent of its height, left in percent of its width, width in px. */
const SHAPES: readonly Mark[] = [
  { kind: "steps", top: "3%", left: "78%", w: 300 },
  { kind: "ruler", top: "12%", left: "2%", w: 180 },
  { kind: "arcs", top: "24%", left: "-6%", w: 340 },
  { kind: "band", top: "42%", left: "82%", w: 360 },
  { kind: "notch", top: "60%", left: "1%", w: 240, flip: true },
  { kind: "arcs", top: "74%", left: "86%", w: 280, flip: true },
  { kind: "steps", top: "88%", left: "8%", w: 220, flip: true },
];

/**
 * Other sets of marks on the same ground, so no two sections share a backdrop. `facts` suits a
 * short strip: a fan of lines top left, nested frames bottom right and a band behind the middle.
 */
const SETS = {
  page: SHAPES,
  // How we work: a ruled sheet for the top, a filing frame for leaving, a cut edge for the limits.
  terms: [
    { kind: "ruler", top: "6%", left: "3%", w: 240, strong: true },
    { kind: "frames", top: "4%", left: "84%", w: 220 },
    { kind: "notch", top: "56%", left: "-4%", w: 200, flip: true },
  ],
  leave: [
    { kind: "crop", top: "4%", left: "4%", w: 160, strong: true },
    { kind: "plug", top: "8%", left: "86%", w: 200, flip: true },
    { kind: "hatch", top: "calc(100% - 40px)", left: "50%", w: 420, strong: true },
  ],
  limits: [
    { kind: "fault", top: "6%", left: "80%", w: 260 },
    { kind: "bracket", top: "30%", left: "1%", w: 56, strong: true },
    { kind: "ruler", top: "calc(100% - 44px)", left: "64%", w: 220 },
  ],
  // The best tools guide: a fan and nested frames round the title, a ruled sheet's crop marks,
  // and a bracket beside the answers.
  pick: [
    { kind: "fan", top: "-6%", left: "88%", w: 300, flip: true },
    { kind: "frames", top: "58%", left: "-5%", w: 240 },
    { kind: "ruler", top: "calc(100% - 40px)", left: "62%", w: 220, strong: true },
  ],
  shelf: [
    { kind: "crop", top: "3%", left: "86%", w: 170, strong: true },
    { kind: "hatch", top: "calc(100% - 34px)", left: "4%", w: 420, strong: true },
    { kind: "notch", top: "40%", left: "-4%", w: 180 },
  ],
  asked: [
    { kind: "bracket", top: "12%", left: "1%", w: 56, strong: true },
    { kind: "spans", top: "70%", left: "88%", w: 170, strong: true },
    { kind: "band", top: "-4%", left: "56%", w: 300 },
  ],
  // The blog: a ruled index sheet, a quiet reading sheet with marks only in the far margins, and its dark closing.
  blogShelf: [
    { kind: "ruler", top: "2%", left: "4%", w: 220, strong: true },
    { kind: "bracket", top: "14%", left: "calc(100% - 76px)", w: 56 },
    { kind: "spans", top: "58%", left: "-2%", w: 160 },
    { kind: "crop", top: "calc(100% - 110px)", left: "86%", w: 150 },
  ],
  blogRead: [
    { kind: "notch", top: "1%", left: "-4%", w: 200 },
    { kind: "crop", top: "46%", left: "91%", w: 120 },
    { kind: "ruler", top: "calc(100% - 40px)", left: "2%", w: 180 },
  ],
  blogEnd: [
    { kind: "frames", top: "-3%", left: "-2%", w: 260 },
    { kind: "hatch", top: "6%", left: "56%", w: 420, strong: true },
    { kind: "steps", top: "64%", left: "88%", w: 220, flip: true },
  ],
  // The roadmap page: one sheet per light section, none shared with the homepage.
  roadTop: [
    { kind: "ruler", top: "20px", left: "6%", w: 260, strong: true },
    { kind: "steps", top: "54%", left: "88%", w: 240, flip: true },
    { kind: "crop", top: "8%", left: "84%", w: 160, strong: true },
    { kind: "hatch", top: "calc(100% - 34px)", left: "12%", w: 420 },
  ],
  roadNext: [
    { kind: "spans", top: "4%", left: "2%", w: 180, strong: true },
    { kind: "arcs", top: "62%", left: "90%", w: 220, flip: true },
  ],
  roadRules: [
    { kind: "bracket", top: "10%", left: "1%", w: 52, strong: true },
    { kind: "fan", top: "64%", left: "86%", w: 280, flip: true },
    { kind: "ruler", top: "calc(100% - 46px)", left: "56%", w: 220 },
  ],
  roadAsk: [
    { kind: "frames", top: "8%", left: "84%", w: 240 },
    { kind: "fault", top: "58%", left: "-3%", w: 240 },
    { kind: "crop", top: "calc(100% - 120px)", left: "80%", w: 150, strong: true },
  ],
  // The use case pages: one set per section, so the four sheets never share a backdrop.
  caseTop: [
    { kind: "bracket", top: "10%", left: "1%", w: 48, strong: true },
    { kind: "ruler", top: "3%", left: "62%", w: 260, strong: true },
    { kind: "frames", top: "calc(100% - 150px)", left: "-3%", w: 240 },
  ],
  caseScreens: [
    { kind: "spans", top: "5%", left: "2%", w: 170, strong: true },
    { kind: "notch", top: "calc(100% - 140px)", left: "-4%", w: 200, flip: true },
  ],
  caseRecord: [
    { kind: "hatch", top: "20px", left: "4%", w: 380, strong: true },
    { kind: "crop", top: "6%", left: "86%", w: 150, strong: true },
    { kind: "steps", top: "calc(100% - 180px)", left: "88%", w: 200 },
    { kind: "fan", top: "calc(100% - 90px)", left: "-3%", w: 240, flip: true },
  ],
  caseClose: [
    { kind: "frames", top: "6%", left: "-3%", w: 260 },
    { kind: "hatch", top: "18px", left: "56%", w: 420, strong: true },
    { kind: "arcs", top: "60%", left: "90%", w: 220, flip: true },
  ],
  // Health report page: a ruler over the upload panel, a plug where the file goes in, a hatched strip under it.
  upload: [
    { kind: "ruler", top: "5%", left: "70%", w: 240, strong: true },
    { kind: "plug", top: "40%", left: "-5%", w: 220 },
    { kind: "hatch", top: "calc(100% - 44px)", left: "56%", w: 420, strong: true },
  ],
  // Health report questions: a cut corner behind the price card, crop marks and a fan.
  beforeBuy: [
    { kind: "notch", top: "8%", left: "88%", w: 200, flip: true },
    { kind: "crop", top: "calc(100% - 120px)", left: "3%", w: 150, strong: true },
    { kind: "fan", top: "-6%", left: "-3%", w: 280 },
  ],
  // The error page's ways on: a stepped bracket, a notch and a ruler, like a detour sketched in.
  detour: [
    { kind: "bracket", top: "14%", left: "calc(100% - 76px)", w: 56, strong: true },
    { kind: "notch", top: "58%", left: "-3%", w: 220, flip: true },
    { kind: "ruler", top: "calc(100% - 44px)", left: "54%", w: 220, strong: true },
  ],
  // Free tools: a workbench shelf of frames, the once-versus-always sheet, the how-to bench and the letter.
  toolsShelf: [
    { kind: "frames", top: "6%", left: "88%", w: 200 },
    { kind: "ruler", top: "calc(100% - 40px)", left: "6%", w: 260 },
    { kind: "hatch", top: "40%", left: "-4%", w: 220 },
  ],
  toolsOnce: [
    { kind: "spans", top: "8%", left: "-3%", w: 260 },
    { kind: "bracket", top: "30%", left: "93%", w: 90 },
  ],
  toolsBench: [
    { kind: "notch", top: "6%", left: "88%", w: 180, flip: true },
    { kind: "fan", top: "70%", left: "-2%", w: 240 },
  ],
  toolsMail: [
    { kind: "crop", top: "12%", left: "86%", w: 160 },
    { kind: "steps", top: "40%", left: "-2%", w: 180, flip: true },
  ],
  facts: [
    { kind: "fan", top: "-18%", left: "-3%", w: 380 },
    { kind: "band", top: "6%", left: "38%", w: 300, flip: true },
    { kind: "frames", top: "52%", left: "84%", w: 300 },
    { kind: "ruler", top: "92%", left: "24%", w: 220 },
  ],
  // The changelog's top: a stepped bracket down the right edge and spans, like entries filed in order.
  release: [
    { kind: "bracket", top: "10%", left: "calc(100% - 64px)", w: 52, strong: true },
    { kind: "spans", top: "calc(100% - 96px)", left: "2%", w: 170, strong: true },
    { kind: "crop", top: "3%", left: "4%", w: 150 },
  ],
  // The changelog's ledger: a ruler down each margin and hatched bars, like a ruled book.
  logbook: [
    { kind: "ruler", top: "2%", left: "70%", w: 260, strong: true },
    { kind: "hatch", top: "40%", left: "-3%", w: 300 },
    { kind: "frames", top: "72%", left: "88%", w: 220 },
    { kind: "hatch", top: "calc(100% - 30px)", left: "52%", w: 360, flip: true },
  ],
  // Legal pages: a stepped bracket and crop marks beside the reading sheet, a ruler under it.
  clauses: [
    { kind: "bracket", top: "4%", left: "-2%", w: 120 },
    { kind: "crop", top: "2%", left: "86%", w: 180 },
    { kind: "spans", top: "46%", left: "90%", w: 220 },
    { kind: "ruler", top: "calc(100% - 36px)", left: "8%", w: 240 },
  ],
  // On ink, round the legal closing: crop marks, a fan and a hatched strip.
  legalClose: [
    { kind: "crop", top: "8%", left: "2%", w: 200 },
    { kind: "fan", top: "56%", left: "86%", w: 260, flip: true },
    { kind: "hatch", top: "calc(100% - 26px)", left: "40%", w: 360 },
  ],
  costs: [
    { kind: "steps", top: "70%", left: "-4%", w: 260, flip: true },
    { kind: "ruler", top: "5%", left: "30%", w: 240 },
    { kind: "frames", top: "-6%", left: "88%", w: 240 },
    { kind: "arcs", top: "78%", left: "40%", w: 220 },
  ],
  trace: [
    { kind: "arcs", top: "30%", left: "-8%", w: 320 },
    { kind: "steps", top: "4%", left: "84%", w: 220 },
    { kind: "ruler", top: "93%", left: "62%", w: 200 },
  ],
  errors: [
    { kind: "frames", top: "6%", left: "-4%", w: 260 },
    { kind: "arcs", top: "60%", left: "88%", w: 260, flip: true },
    { kind: "ruler", top: "95%", left: "12%", w: 220 },
  ],
  alerts: [
    { kind: "band", top: "8%", left: "-6%", w: 320 },
    { kind: "steps", top: "74%", left: "86%", w: 240 },
    { kind: "fan", top: "88%", left: "30%", w: 220 },
  ],
  guard: [
    { kind: "notch", top: "70%", left: "-3%", w: 220, flip: true },
    { kind: "frames", top: "2%", left: "80%", w: 260 },
    { kind: "ruler", top: "94%", left: "70%", w: 240 },
  ],
  // The About page: its own sheet per light section, none shared with the homepage.
  aboutWhy: [
    { kind: "crop", top: "5%", left: "3%", w: 170, strong: true },
    { kind: "steps", top: "64%", left: "88%", w: 220, flip: true },
    { kind: "hatch", top: "calc(100% - 28px)", left: "12%", w: 420 },
  ],
  aboutRules: [
    { kind: "ruler", top: "26px", left: "54%", w: 260, strong: true },
    { kind: "notch", top: "48%", left: "-3%", w: 200 },
    { kind: "fan", top: "72%", left: "86%", w: 260, flip: true },
  ],
  aboutClose: [
    { kind: "frames", top: "6%", left: "86%", w: 220 },
    { kind: "arcs", top: "62%", left: "-5%", w: 260 },
    { kind: "hatch", top: "20px", left: "24%", w: 420, strong: true },
  ],
  stack: [
    { kind: "plug", top: "6%", left: "-5%", w: 260 },
    { kind: "ruler", top: "3%", left: "70%", w: 220 },
    { kind: "plug", top: "64%", left: "90%", w: 200, flip: true },
    { kind: "arcs", top: "90%", left: "18%", w: 200 },
  ],
  // Marks that echo a trace: hatched span bars, crop marks, a stepped bracket.
  works: [
    { kind: "hatch", top: "22px", left: "58%", w: 420, strong: true },
    { kind: "crop", top: "14px", left: "86%", w: 150, strong: true },
    { kind: "bracket", top: "calc(100% - 330px)", left: "calc(100% - 70px)", w: 56, strong: true },
    { kind: "spans", top: "calc(100% - 100px)", left: "3%", w: 150, strong: true },
    { kind: "crop", top: "calc(100% - 104px)", left: "79%", w: 150, strong: true },
    { kind: "hatch", top: "calc(100% - 40px)", left: "34%", w: 420, flip: true, strong: true },
  ],
  // Crop marks and a ruler, like a measured sheet.
  broke: [
    { kind: "crop", top: "5%", left: "82%", w: 170, strong: true },
    { kind: "ruler", top: "calc(100% - 60px)", left: "6%", w: 200, strong: true },
  ],
  // The sections that once sat on flat cream, each with its own quiet set.
  fix: [
    { kind: "crop", top: "4%", left: "84%", w: 160, strong: true },
    { kind: "steps", top: "38%", left: "-5%", w: 240 },
    { kind: "ruler", top: "6%", left: "8%", w: 200 },
  ],
  setup: [
    { kind: "plug", top: "5%", left: "86%", w: 220 },
    { kind: "ruler", top: "3%", left: "6%", w: 220, strong: true },
    { kind: "arcs", top: "52%", left: "-6%", w: 260 },
  ],
  price: [
    { kind: "frames", top: "3%", left: "82%", w: 260 },
    { kind: "spans", top: "14%", left: "3%", w: 180, strong: true },
    { kind: "hatch", top: "calc(100% - 36px)", left: "8%", w: 420, strong: true },
    { kind: "crop", top: "calc(100% - 120px)", left: "84%", w: 150, strong: true },
  ],
  answers: [
    { kind: "bracket", top: "18%", left: "calc(100% - 80px)", w: 56, strong: true },
    { kind: "fan", top: "-8%", left: "-3%", w: 320 },
    { kind: "steps", top: "62%", left: "-4%", w: 200, flip: true },
  ],
  note: [
    { kind: "band", top: "12%", left: "-5%", w: 320 },
    { kind: "arcs", top: "40%", left: "84%", w: 260, flip: true },
    { kind: "ruler", top: "calc(100% - 50px)", left: "40%", w: 220, strong: true },
  ],
  // On ink: crop marks round the closing scene, a ruler and a fan, like the light sheets.
  close: [
    { kind: "fan", top: "-4%", left: "-3%", w: 320 },
    { kind: "crop", top: "4%", left: "84%", w: 170, strong: true },
    { kind: "ruler", top: "34%", left: "4%", w: 200, strong: true },
    { kind: "arcs", top: "56%", left: "88%", w: 240, flip: true },
  ],
  footer: [
    { kind: "arcs", top: "2%", left: "-6%", w: 300 },
    { kind: "frames", top: "4%", left: "88%", w: 220 },
    { kind: "ruler", top: "36%", left: "72%", w: 220, strong: true },
    { kind: "hatch", top: "3%", left: "40%", w: 420, strong: true },
  ],
  // Compare pages: a measured sheet for the side-by-side, a stepped run for switching, a quiet set for questions.
  versus: [
    { kind: "crop", top: "3%", left: "86%", w: 160, strong: true },
    { kind: "spans", top: "calc(100% - 110px)", left: "2%", w: 170, strong: true },
    { kind: "ruler", top: "4%", left: "4%", w: 220 },
  ],
  moves: [
    { kind: "steps", top: "6%", left: "82%", w: 240 },
    { kind: "plug", top: "64%", left: "-4%", w: 220 },
    { kind: "hatch", top: "calc(100% - 30px)", left: "46%", w: 420, strong: true },
  ],
  asks: [
    { kind: "bracket", top: "10%", left: "2%", w: 56, strong: true },
    { kind: "frames", top: "70%", left: "86%", w: 220 },
    { kind: "fan", top: "-6%", left: "70%", w: 280, flip: true },
  ],
  // The integrations page: plugs and a ruler round the stack finder's sheet.
  plugs: [
    { kind: "plug", top: "4%", left: "88%", w: 220, strong: true },
    { kind: "frames", top: "62%", left: "-4%", w: 240 },
    { kind: "ruler", top: "calc(100% - 40px)", left: "52%", w: 240, strong: true },
  ],
  // Under its questions: span bars, a bracket and a fan, none of them shared with the homepage.
  wire: [
    { kind: "spans", top: "8%", left: "84%", w: 170, strong: true },
    { kind: "bracket", top: "30%", left: "1%", w: 48, strong: true },
    { kind: "fan", top: "calc(100% - 140px)", left: "78%", w: 260, flip: true },
  ],
  // The answers pages: a stepped bracket and ruler beside the question index, crop marks round an
  // answer's picture, and a hatched band with frames down the long-form column.
  askIndex: [
    { kind: "bracket", top: "30%", left: "-1%", w: 48, strong: true },
    { kind: "ruler", top: "6%", left: "62%", w: 240 },
    { kind: "fan", top: "82%", left: "86%", w: 260, flip: true },
  ],
  askTop: [
    { kind: "crop", top: "8%", left: "88%", w: 160, strong: true },
    { kind: "notch", top: "56%", left: "-3%", w: 200 },
    { kind: "hatch", top: "calc(100% - 30px)", left: "52%", w: 360 },
  ],
  askRead: [
    { kind: "frames", top: "4%", left: "86%", w: 220 },
    { kind: "band", top: "46%", left: "-6%", w: 300, flip: true },
    { kind: "steps", top: "80%", left: "88%", w: 200 },
  ],
  secure: [
    { kind: "notch", top: "4%", left: "86%", w: 200 },
    { kind: "fan", top: "70%", left: "-2%", w: 300, flip: true },
    { kind: "band", top: "88%", left: "60%", w: 280 },
  ],
  // The security page: each light sheet and its dark closing get their own set.
  controls: [
    { kind: "frames", top: "4%", left: "-3%", w: 220 },
    { kind: "ruler", top: "calc(100% - 44px)", left: "56%", w: 240, strong: true },
    { kind: "notch", top: "8%", left: "88%", w: 180 },
  ],
  ledger: [
    { kind: "bracket", top: "30%", left: "1%", w: 48, strong: true },
    { kind: "crop", top: "6%", left: "84%", w: 160, strong: true },
    { kind: "hatch", top: "calc(100% - 30px)", left: "20%", w: 420 },
  ],
  yours: [
    { kind: "spans", top: "3%", left: "4%", w: 160, strong: true },
    { kind: "arcs", top: "62%", left: "88%", w: 240, flip: true },
  ],
  vaultClose: [
    { kind: "frames", top: "6%", left: "86%", w: 220 },
    { kind: "ruler", top: "90%", left: "6%", w: 220, strong: true },
    { kind: "band", top: "70%", left: "60%", w: 280 },
  ],
  // Contact: a margin ruler and crop marks round the ruled sheet, then frames and a fan round the form.
  ruled: [
    { kind: "ruler", top: "6%", left: "4%", w: 220, strong: true },
    { kind: "crop", top: "8%", left: "84%", w: 160, strong: true },
    { kind: "hatch", top: "calc(100% - 30px)", left: "58%", w: 420 },
  ],
  post: [
    { kind: "frames", top: "6%", left: "86%", w: 220 },
    { kind: "fan", top: "64%", left: "-3%", w: 300, flip: true },
    { kind: "ruler", top: "calc(100% - 40px)", left: "70%", w: 200 },
  ],
  // The status page's history sheet: a band behind the heading, crop marks round the ledger, a ruler under it.
  uptime: [
    { kind: "band", top: "10%", left: "-5%", w: 300 },
    { kind: "crop", top: "6%", left: "86%", w: 160, strong: true },
    { kind: "ruler", top: "calc(100% - 44px)", left: "52%", w: 220, strong: true },
  ],
  // On ink, round the status page's report: frames top right, a stepped bracket and a fan low left.
  report: [
    { kind: "frames", top: "6%", left: "86%", w: 220 },
    { kind: "bracket", top: "20%", left: "2%", w: 56 },
    { kind: "fan", top: "72%", left: "-2%", w: 260, flip: true },
  ],
  // The switch page: a sheet per section, none shared with the homepage.
  moveFrom: [
    { kind: "plug", top: "8%", left: "88%", w: 200, flip: true },
    { kind: "ruler", top: "calc(100% - 44px)", left: "58%", w: 240, strong: true },
    { kind: "fault", top: "64%", left: "-4%", w: 240 },
  ],
  swap: [
    { kind: "hatch", top: "18px", left: "6%", w: 420, strong: true },
    { kind: "frames", top: "58%", left: "88%", w: 220, flip: true },
    { kind: "bracket", top: "20%", left: "1%", w: 48 },
  ],
  history: [
    { kind: "spans", top: "6%", left: "82%", w: 200, strong: true },
    { kind: "arcs", top: "70%", left: "-5%", w: 260 },
  ],
  leaving: [
    { kind: "crop", top: "6%", left: "4%", w: 160, strong: true },
    { kind: "notch", top: "56%", left: "90%", w: 200 },
    { kind: "hatch", top: "calc(100% - 30px)", left: "30%", w: 420, flip: true },
  ],
  // The sign-in sheet: marks only in the form's margins, a hatch by the logo, a fan low left, crop marks and a ruler.
  access: [
    { kind: "hatch", top: "4%", left: "24%", w: 300, flip: true },
    { kind: "fan", top: "56%", left: "-6%", w: 340, flip: true, strong: true },
    { kind: "crop", top: "84%", left: "31%", w: 150, strong: true },
    { kind: "ruler", top: "calc(100% - 44px)", left: "16%", w: 220, strong: true },
  ],
  // The sign-up sheet: a fan low on the right, a ruler under the form and a stepped corner on the left.
  signup: [
    { kind: "fan", top: "calc(100% - 250px)", left: "74%", w: 260, strong: true },
    { kind: "ruler", top: "calc(100% - 92px)", left: "8%", w: 200, strong: true },
    { kind: "steps", top: "36%", left: "-14%", w: 180, flip: true },
  ],
  // The password reset sheet: a ruler across the top, a stepped corner low right and crop marks low left.
  recover: [
    { kind: "ruler", top: "5%", left: "30%", w: 240, strong: true },
    { kind: "steps", top: "calc(100% - 190px)", left: "70%", w: 200, strong: true },
    { kind: "crop", top: "78%", left: "-2%", w: 150, strong: true },
  ],
  // The sign-in error sheet: one fault mark by the form and a notch in the bottom margin.
  fault: [
    { kind: "fault", top: "16%", left: "72%", w: 200, strong: true },
    { kind: "notch", top: "calc(100% - 150px)", left: "6%", w: 180, strong: true },
  ],
  // The invitation sheet: nested frames top right, arcs low left and a ruler under the form.
  invite: [
    { kind: "frames", top: "4%", left: "76%", w: 220, strong: true },
    { kind: "arcs", top: "64%", left: "-8%", w: 260, strong: true },
    { kind: "ruler", top: "calc(100% - 40px)", left: "40%", w: 200, strong: true },
  ],
  // The terminal sheet: span bars by the heading, a bracket down the right margin and a hatch at the foot.
  terminal: [
    { kind: "spans", top: "12%", left: "2%", w: 140, strong: true },
    { kind: "bracket", top: "40%", left: "calc(100% - 70px)", w: 56, strong: true },
    { kind: "hatch", top: "calc(100% - 30px)", left: "10%", w: 380, strong: true },
  ],
  // Refer: crop marks and a ruler round the ruled sheet, a notch and a fan in the far margins.
  fine: [
    { kind: "crop", top: "6%", left: "3%", w: 170, strong: true },
    { kind: "notch", top: "10%", left: "88%", w: 180, flip: true },
    { kind: "fan", top: "calc(100% - 90px)", left: "-2%", w: 260 },
    { kind: "ruler", top: "calc(100% - 36px)", left: "64%", w: 220, strong: true },
  ],
  // Docs: a ruler and nested frames round the start tiles, a fan and crop marks round the shelf of
  // guides, and a quiet bracket and ruler beside the reading column.
  docsTop: [
    { kind: "ruler", top: "6%", left: "4%", w: 220, strong: true },
    { kind: "frames", top: "8%", left: "84%", w: 240 },
    { kind: "hatch", top: "calc(100% - 30px)", left: "52%", w: 420, strong: true },
  ],
  docsShelf: [
    { kind: "fan", top: "-2%", left: "-3%", w: 300 },
    { kind: "crop", top: "3%", left: "86%", w: 160, strong: true },
    { kind: "spans", top: "calc(100% - 90px)", left: "80%", w: 160, strong: true },
  ],
  docsRead: [
    { kind: "bracket", top: "40px", left: "calc(100% - 70px)", w: 48 },
    { kind: "ruler", top: "18px", left: "3%", w: 200 },
  ],
  // Pricing page: span bars and a ruler for what counts, a cut corner and stepped bracket for the table,
  // nested frames and a fan for AI checks, arcs and hatching for the questions.
  counts: [
    { kind: "spans", top: "6%", left: "2%", w: 200, strong: true },
    { kind: "ruler", top: "calc(100% - 44px)", left: "30%", w: 260, strong: true },
    { kind: "notch", top: "60%", left: "-4%", w: 180 },
  ],
  table: [
    { kind: "bracket", top: "30%", left: "calc(100% - 76px)", w: 56, strong: true },
    { kind: "steps", top: "-2%", left: "-4%", w: 240 },
    { kind: "crop", top: "calc(100% - 90px)", left: "6%", w: 160, strong: true },
  ],
  checks: [
    { kind: "frames", top: "4%", left: "-5%", w: 240 },
    { kind: "fan", top: "70%", left: "88%", w: 260, flip: true },
    { kind: "hatch", top: "calc(100% - 30px)", left: "50%", w: 420, strong: true },
  ],
  pricefaq: [
    { kind: "arcs", top: "8%", left: "86%", w: 260 },
    { kind: "hatch", top: "16px", left: "4%", w: 360, strong: true },
    { kind: "ruler", top: "calc(100% - 50px)", left: "70%", w: 220, strong: true },
  ],
} satisfies Record<string, readonly Mark[]>;

const LINE = "rgba(9,9,9,0.14)";
const H: Record<Kind, number> = { steps: 100, arcs: 100, band: 40, notch: 130, ruler: 12, fan: 70, frames: 80, plug: 60, spans: 64, crop: 60, bracket: 150, hatch: 8, fault: 60 };
/** Marks for a section whose paper only shows in margins draw a little darker, so they still read. */
const LINE_STRONG = "rgba(9,9,9,0.24)";

/** The same marks drawn in cream, for the ink ground. */
const INK_LINE = "rgba(236,234,227,0.12)";
const INK_LINE_STRONG = "rgba(236,234,227,0.2)";

function Shape({ kind, w, flip, strong, ink = false }: { kind: Kind; w: number; flip?: boolean; strong?: boolean; ink?: boolean }) {
  const id = `hatch-${kind}-${w}${strong ? "-strong" : ""}${ink ? "-ink" : ""}`;
  const hatch = ink ? (strong ? "rgba(236,234,227,0.13)" : "rgba(236,234,227,0.07)") : strong ? "rgba(9,9,9,0.15)" : "rgba(9,9,9,0.075)";
  const line = ink ? (strong ? INK_LINE_STRONG : INK_LINE) : strong ? LINE_STRONG : LINE;
  const fill = `url(#${id})`;
  return (
    <svg width={w} height={(w * H[kind]) / 100} viewBox={`0 0 100 ${H[kind]}`} style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <defs>
        <pattern id={id} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="3" stroke={hatch} strokeWidth="0.6" />
        </pattern>
      </defs>
      <g fill="none" stroke={line} strokeWidth={100 / w}>
        {kind === "steps" && <path d="M0 100 V75 H25 V50 H50 V25 H75 V0 H100 V100 Z" fill={fill} stroke="none" />}
        {kind === "arcs" && [30, 55, 80, 99].map((r, i) => <path key={r} d={`M0 ${r} A${r} ${r} 0 0 0 ${r} 0`} transform="translate(0 100) scale(1 -1)" fill={i === 1 ? fill : "none"} />)}
        {kind === "band" && <path d="M12 0 H100 L88 40 H0 Z" fill={fill} stroke="none" />}
        {kind === "notch" && <path d="M0 0 H72 L100 28 V130 H0 Z" fill={fill} stroke="none" />}
        {kind === "fan" && Array.from({ length: 9 }, (_, i) => <path key={i} d={`M0 0 L${100 * Math.cos((i * Math.PI) / 16)} ${100 * Math.sin((i * Math.PI) / 16)}`} />)}
        {kind === "frames" && [0, 10, 20].map((d, i) => <path key={d} d={`M${d} ${d} H${100 - d} V${80 - d} H${d} Z`} fill={i === 2 ? fill : "none"} />)}
        {kind === "plug" && (
          <>
            <path d="M0 6 H64 V54 H0 Z" fill={fill} />
            <path d="M64 20 H100 M64 40 H100 M80 6 V54" />
          </>
        )}
        {kind === "spans" &&
          [
            [0, 0, 92],
            [8, 14, 30],
            [40, 28, 22],
            [64, 42, 36],
            [70, 56, 10],
          ].map(([x, y, bw]) => <path key={y} d={`M${x} ${y} H${x + bw} V${y + 7} H${x} Z`} fill={fill} />)}
        {kind === "crop" && <path d="M0 10 H8 M10 0 V8 M100 10 H92 M90 0 V8 M0 50 H8 M10 60 V52 M100 50 H92 M90 60 V52" />}
        {kind === "bracket" && <path d="M100 0 H40 V30 H20 V60 H0 V90 H20 V120 H40 V150 H100" />}
        {kind === "fault" && (
          <>
            <path d="M0 22 L18 22 L26 10 L38 30 L50 14 L60 26 L74 8 L84 20 L100 20 V0 H0 Z" fill={fill} stroke="none" />
            <path d="M0 22 L18 22 L26 10 L38 30 L50 14 L60 26 L74 8 L84 20 L100 20" />
            <path d="M0 40 L18 40 L26 28 L38 48 L50 32 L60 44 L74 26 L84 38 L100 38" />
            <path d="M0 40 L18 40 L26 28 L38 48 L50 32 L60 44 L74 26 L84 38 L100 38 V60 H0 Z" fill={fill} stroke="none" />
          </>
        )}
        {kind === "hatch" && <path d="M4 0 H100 L96 8 H0 Z" fill={fill} stroke="none" />}
        {kind === "ruler" && (
          <>
            <path d="M0 12 H100" />
            {Array.from({ length: 11 }, (_, i) => <path key={i} d={`M${i * 10} 12 V${i % 5 === 0 ? 0 : 6}`} />)}
          </>
        )}
      </g>
    </svg>
  );
}

/**
 * Wrap the sections below the hero in this. Sections inside should leave their own background
 * transparent so the ground shows; cards and product panels keep their own fills. `marks` picks
 * which set of drafting marks is drawn, so neighbouring sections never share a backdrop.
 */
export function PaperGround({
  children,
  className = "",
  marks = "page",
  rich = false,
}: {
  children: ReactNode;
  className?: string;
  /** A named set, or a page's own list of marks. */
  marks?: keyof typeof SETS | readonly Mark[];
  /** A stronger grid and a fine grain, for a section where the paper only shows in margins. */
  rich?: boolean;
}) {
  return (
    <div data-doc-grid="" className={`relative isolate overflow-x-clip text-[#090909] ${className}`} style={rich ? GRID_RICH : GRID}>
      {rich && <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" style={GRAIN} />}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden md:block">
        {(typeof marks === "string" ? (SETS[marks] as readonly Mark[]) : marks).map((s, i) => (
          <span key={i} className="absolute" style={{ top: s.top, left: s.left }}>
            <Shape kind={s.kind} w={s.w} flip={s.flip} strong={s.strong} />
          </span>
        ))}
        <span className="absolute inset-y-0 left-1/2 w-full max-w-[calc(1280px+2px)] -translate-x-1/2 border-x border-[#090909]/[0.07]" />
        {/* Where one sheet meets the next, no rule across the page: print registration marks instead,
            a tick on each column edge and a small target in the middle, so the paper reads as one
            continuous sheet with a quiet join. */}
        <span className="absolute left-1/2 top-0 w-full max-w-[calc(1280px+2px)] -translate-x-1/2">
          <span className="absolute -left-3 top-0 h-px w-6 bg-[#090909]/30" />
          <span className="absolute -right-3 top-0 h-px w-6 bg-[#090909]/30" />
          <svg viewBox="0 0 16 16" className="absolute left-1/2 top-0 size-4 -translate-x-1/2 -translate-y-1/2 text-[#090909]/30">
            <circle cx="8" cy="8" r="4.5" fill="none" stroke="currentColor" />
            <path d="M8 0 V16 M0 8 H16" stroke="currentColor" />
          </svg>
        </span>
      </div>
      {children}
    </div>
  );
}

/**
 * The ink ground's texture layers: grain, a set of drafting marks in cream and the content column's
 * edges, as on the light sheets. Put it first inside a `relative isolate` dark section whose own
 * style is INK_GRID.
 */
export function InkMarks({ marks }: { marks: keyof typeof SETS }) {
  return (
    <>
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" style={INK_GRAIN} />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden overflow-hidden md:block">
        {(SETS[marks] as readonly Mark[]).map((s, i) => (
          <span key={i} className="absolute" style={{ top: s.top, left: s.left }}>
            <Shape kind={s.kind} w={s.w} flip={s.flip} strong={s.strong} ink />
          </span>
        ))}
        <span className="absolute inset-y-0 left-1/2 w-full max-w-[calc(1280px+2px)] -translate-x-1/2 border-x border-[#eceae3]/[0.07]" />
      </div>
    </>
  );
}

/** Dash rows on the dark sections: the proof strip, the step-6 panel and the 2 a.m. section. */
export const DASHES = { backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='64' height='14'><g fill='%23eceae3'><rect x='0' y='0' width='22' height='2' opacity='0.14'/><rect x='30' y='0' width='10' height='2' opacity='0.1'/><rect x='12' y='7' width='34' height='2' opacity='0.08'/></g></svg>")` } as const;
