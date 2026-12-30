// The facts the About page tells, kept apart from the layout so a test can check them.

/** A 12x12 pixel icon: "#" is cream (or ink on light ground), "y" is yellow, "." is empty. */
export type Pixels = readonly string[];

const CODE: Pixels = [
  "............",
  "............",
  "...#....#...",
  "..#......#..",
  ".#...yy...#.",
  "#....yy....#",
  ".#...yy...#.",
  "..#......#..",
  "...#....#...",
  "............",
  "............",
  "............",
];
const PIN: Pixels = [
  "............",
  "....####....",
  "...#....#...",
  "..#..yy..#..",
  "..#..yy..#..",
  "...#....#...",
  "....#..#....",
  ".....##.....",
  ".....##.....",
  "............",
  "..########..",
  "............",
];
const SERVER: Pixels = [
  "............",
  ".##########.",
  ".#........#.",
  ".#.yy.....#.",
  ".##########.",
  ".#........#.",
  ".#.yy.....#.",
  ".##########.",
  ".....##.....",
  ".....##.....",
  "..########..",
  "............",
];
const BRANCH: Pixels = [
  "............",
  "..#.....yy..",
  "..#.....yy..",
  "..#......#..",
  "..#.....#...",
  "..#....#....",
  "..#...#.....",
  "..#..#......",
  "..#.#.......",
  "..##........",
  ".###........",
  "............",
];
const LENS: Pixels = [
  "............",
  "...####.....",
  "..#....#....",
  ".#..yy..#...",
  ".#..yy..#...",
  ".#......#...",
  "..#....#....",
  "...####.#...",
  "........#...",
  ".........#..",
  "..........#.",
  "............",
];
const COIN: Pixels = [
  "............",
  "....####....",
  "..##....##..",
  ".#...yy...#.",
  ".#..y.....#.",
  "#....yy....#",
  "#......y...#",
  ".#...yy...#.",
  ".#........#.",
  "..##....##..",
  "....####....",
  "............",
];
const DOOR: Pixels = [
  "............",
  ".#######....",
  ".#.....#....",
  ".#.....#....",
  ".#...y.#..#.",
  ".#.....#.##.",
  ".#.....####.",
  ".#.....#.##.",
  ".#.....#..#.",
  ".#.....#....",
  ".#######....",
  "............",
];

/** Four hard facts under the hero; each links to the page that backs it. */
export const FACTS = [
  { icon: CODE, name: "Open source", big: "MIT", text: "The whole product is open code on GitHub.", href: "https://github.com/Uncoil-dev/Uncoil" },
  { icon: PIN, name: "EU region", big: "EU", text: "Traces are stored on a server we run in Lauterbourg, France.", href: "/security" },
  { icon: SERVER, name: "Self-host", big: "Yours", text: "Run it on your own servers, or use our cloud.", href: "/docs/self-hosting" },
  { icon: BRANCH, name: "In public", big: "Public", text: "Every change lands as a pull request you can read.", href: "https://github.com/Uncoil-dev/Uncoil/pulls?q=is%3Apr" },
] as const;

/** What decides what gets built. Each one names a thing you can check on the site. */
export const PRINCIPLES = [
  {
    icon: LENS,
    name: "Open on the failure",
    text: "A failed run opens on the step that broke, not on a wall of charts. If a screen doesn't help you find or fix a failure, it waits.",
    proof: "See a failed run in the demo",
    href: "/demo/project/tracing",
  },
  {
    icon: COIN,
    name: "Free has to be useful",
    text: "The free plan is a real plan for a real agent, with no card. Paid plans add room and alerts, not the basics.",
    proof: "Compare the plans",
    href: "/pricing",
  },
  {
    icon: DOOR,
    name: "Easy to leave",
    text: "OpenTelemetry in, CSV and JSON out. You stay because it helps, not because your data is stuck.",
    proof: "Read the export docs",
    href: "/docs/export",
  },
] as const;

/** Six of the real releases, oldest first, with what each one shipped. */
export const RELEASES = [
  { tag: "v0.1.0", date: "2026-10-12", name: "First release", items: ["EU cloud region", "Docs in Markdoc", "Alerts to Microsoft Teams"] },
  { tag: "v0.4.0", date: "2026-10-15", name: "Tracing", items: ["Error groups", "Timeline and flow graph of a run", "Nested steps in both SDKs"] },
  { tag: "v0.8.0", date: "2026-10-22", name: "Scores", items: ["Thumbs up or down on a run", "Score this run button", "Rules that score runs by themselves"] },
  { tag: "v.0.11.0", date: "2026-10-26", name: "Setup", items: ["Sign in from the command line", "Set up with your coding agent", "Live first-trace check"] },
  { tag: "v0.24.0", date: "2026-12-05", name: "Compare", items: ["Two runs side by side, first difference marked", "Context window use per model step", "Project lookup in the API"] },
  { tag: "v0.30.0", date: "2026-12-09", name: "Costs", items: ["Price from public list prices", "Spend by session and by repo", "Error rate before and after a fix"] },
] as const;

export const releaseUrl = (tag: string) => `https://github.com/Uncoil-dev/Uncoil/releases/tag/${tag}`;

/** "2026-10-12" as "Oct 12", read in UTC so the server and the browser agree. */
export function shortDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/**
 * A plain log of the demo run the Why section shows (order-status, run_52a40b9fcfa2). The failed
 * tool call is in there, written like every other line, and the run still ends with a reply.
 */
export const LOG = [
  ["12:04:31.102", "order-status", "run started"],
  ["12:04:31.562", "claude-haiku-5-5", "460 ms, 2.2K tokens"],
  ["12:04:31.706", "get_customer", "144 ms, ok"],
  ["12:04:31.767", "lookup_order", "61 ms, returned"],
  ["12:04:33.007", "gpt-6.2-sol", "1.24 s, 4.5K tokens"],
  ["12:04:33.102", "order-status", "reply sent in 2.00 s"],
] as const;

/** Where the project is public, with the command that installs it. Same order as ORG_PROFILES. */
export const PLACES = [
  ["GitHub", "Source code", "git clone https://github.com/Uncoil-dev/Uncoil"],
  ["npm", "@uncoil.dev/sdk", "npm install \"@uncoil.dev/sdk\""],
  ["PyPI", "uncoil-sdk", "pip install uncoil-sdk"],
] as const;
