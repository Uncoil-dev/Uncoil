import { formatPrice, plans } from "@/lib/pricing-plans";

const PRO = plans.find((p) => p.id === "pro")!;
const TEAM = plans.find((p) => p.id === "team")!;
const FREE = plans.find((p) => p.id === "free")!;

/** Fields the applicant fills in; they become the lines of the pre-written email. */
export const APPLY_FIELDS = [
  "Who you are (startup, student or educator, open-source project):",
  "Link (site, school page or repository):",
  "Plan you want (Pro or Team):",
  "What your agent does:",
] as const;

export const APPLY_EMAIL = "hello@uncoil.dev";
export const APPLY_SUBJECT = "Uncoil discount";
export const APPLY_HREF = `mailto:${APPLY_EMAIL}?subject=${encodeURIComponent(APPLY_SUBJECT)}&body=${encodeURIComponent(APPLY_FIELDS.join("\n") + "\n")}`;

export type Row = { plan: string; list: string; pay: string };

export type Program = {
  id: string;
  name: string;
  deal: string;
  who: string;
  /** What applicants below the bar in `who` can do, on programs that have one. */
  small?: string;
  how: string;
  note: string;
  /** A 12x12 pixel icon: "#" takes the text colour, "y" is yellow. */
  icon: readonly string[];
  rows: readonly Row[];
};

const half = (monthly: number) => formatPrice(monthly / 2);

export const PROGRAMS: readonly Program[] = [
  {
    id: "startups",
    icon: ["....yy......", "...####.....", "..##..##....", "..#....#....", "..#.yy.#....", "..#.yy.#....", "..#....#....", ".##....##...", "#.#....#.#..", "#..####..#..", "...y..y.....", "...y..y....."],
    name: "Startups",
    deal: "50% off the first year",
    who: "Companies under two years old.",
    how: "Send us your company site. We reply with a code for Pro or Team.",
    note: "Per month, for the first year.",
    rows: [
      { plan: PRO.name, list: formatPrice(PRO.monthly), pay: half(PRO.monthly) },
      { plan: TEAM.name, list: formatPrice(TEAM.monthly), pay: half(TEAM.monthly) },
    ],
  },
  {
    id: "students",
    icon: ["............", ".....##.....", "...######...", ".##########.", "...######...", "...#....#.y.", "...#....#.y.", "...######.y.", "..........y.", ".........yyy", "............", "............"],
    name: "Students and educators",
    deal: "Free Pro",
    who: "Students, teachers and researchers using Uncoil for coursework or study.",
    how: "Send a school email address or a link to your course page.",
    note: "Per month.",
    rows: [{ plan: PRO.name, list: formatPrice(PRO.monthly), pay: formatPrice(0) }],
  },
  {
    id: "open-source",
    icon: ["..##........", "..##........", "...#....##..", "...#....##..", "...#.....#..", "...#....#...", "...#...#....", "...#.##.....", "...##.......", "...#........", "..yy........", "..yy........"],
    name: "Open source",
    deal: "Free Pro for the project",
    who: "Public projects under an open-source licence, with 100 GitHub stars or more and commits in the last three months. The project itself runs an AI agent or calls a model.",
    small: "Apply anyway. We look at each one by hand and decide case by case.",
    how: "Send the repository link and say where it uses AI. We set up the plan for one project.",
    note: "Per month, for one project.",
    rows: [{ plan: PRO.name, list: formatPrice(PRO.monthly), pay: formatPrice(0) }],
  },
];

export const STEPS = [
  ["Write to us", "Use the button below. Tell us who you are and which plan you want."],
  ["We check", "A person reads it and replies."],
  ["You get a code", "Enter it in the promo box at checkout, or we switch the plan on for you."],
] as const;

/** The questions the full-plan section answers, each read from the plan data so the page can't drift from pricing. */
export function planAnswers() {
  return [
    { tag: "Limits", q: "Do I get the same limits?", a: `Yes. Pro keeps ${PRO.spans} spans a month for ${PRO.retention} with ${PRO.members} people. Team gets ${TEAM.spans} spans and ${TEAM.members} people. The same as full price.` },
    { tag: "Features", q: "Is anything switched off?", a: "No. Alerts by email and Slack, Ask AI with any question, evaluations and prompt versions all come with the discounted Pro." },
    { tag: "Free", q: "What if I stay on Free?", a: `Free stays free for everyone: ${FREE.spans} spans a month, the trace viewer and what each run costs.` },
  ] as const;
}
