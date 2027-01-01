// What the dark panel on the sign-in page shows. Plain data, so tests can check it without a browser.

export type AuthMode = "sign-in" | "sign-up";

export type Box = { x: number; y: number; w: number; h: number };
type Note = { name: string; icon: readonly [menu: string, index: number]; mark: Box };

/** What the dark panel shows: a heading, one sentence, a real product screen and up to three notes that point into it. */
export type AuthPanel = {
  title: string;
  body: string;
  picture: { src: string; w: number; h: number; crop: Box; alt: string };
  /** A closer cut for phones, where the whole screen would be too small to read. */
  phoneCrop?: Box;
  notes: readonly Note[];
  /** The note the frame comes to rest on after it has visited each one once. */
  rest: number;
};

const TRACING = { src: "/images/product-screens/tracing-4.webp", w: 2000, h: 985, crop: { x: 340, y: 76, w: 1660, h: 697 } };

/** Sign-up has its own panel with the free plan and first steps (sign-up-shell.tsx). */
export const AUTH_PANELS: Record<"sign-in", AuthPanel> = {
  "sign-in": {
    title: "Your runs are waiting.",
    body: "Sign in to pick up where you left off: the latest runs, the step that broke and what each run cost.",
    picture: { ...TRACING, alt: "The Uncoil tracing page: run totals, a chart of runs over time and grouped errors" },
    notes: [
      { name: "Latest runs", icon: ["Product", 0], mark: { x: 350, y: 265, w: 1626, h: 163 } },
      { name: "Failed steps", icon: ["Company", 4], mark: { x: 352, y: 608, w: 1622, h: 90 } },
      { name: "Cost per run", icon: ["Pricing", 0], mark: { x: 1526, y: 143, w: 218, h: 110 } },
    ],
    phoneCrop: { x: 350, y: 508, w: 1000, h: 330 },
    rest: 1,
  },
};
