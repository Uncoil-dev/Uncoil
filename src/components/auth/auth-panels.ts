// What the dark panel on the sign-in and sign-up pages shows. Plain data, so tests can check it without a browser.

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

const TRACING = { src: "/images/product-screens/tracing-2.webp", w: 2000, h: 985, crop: { x: 380, y: 90, w: 1620, h: 680 } };
const TRACE = { src: "/images/product-screens/trace-2.webp", w: 2000, h: 958, crop: { x: 0, y: 0, w: 2000, h: 958 } };

export const AUTH_PANELS: Record<AuthMode, AuthPanel> = {
  "sign-in": {
    title: "Your runs are waiting.",
    body: "Sign in to pick up where you left off: the latest runs, the step that broke and what each run cost.",
    picture: { ...TRACING, alt: "The Uncoil tracing page: run totals, a chart of runs over time and grouped errors" },
    notes: [
      { name: "Latest runs", icon: ["Product", 0], mark: { x: 397, y: 318, w: 1576, h: 206 } },
      { name: "Failed steps", icon: ["Company", 4], mark: { x: 400, y: 600, w: 1572, h: 152 } },
      { name: "Cost per run", icon: ["Pricing", 0], mark: { x: 1522, y: 176, w: 226, h: 122 } },
    ],
    phoneCrop: { x: 396, y: 545, w: 1000, h: 330 },
    rest: 1,
  },
  "sign-up": {
    title: "Three stops to your first trace.",
    body: "Make an account, paste one prompt into your coding agent and run your agent once. Every step lands here.",
    picture: { ...TRACE, alt: "An Uncoil trace: every step of one agent run with its timing" },
    notes: [],
    rest: 0,
  },
};
