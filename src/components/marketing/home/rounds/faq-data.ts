import { plans } from "@/lib/pricing-plans";

const plan = (id: string) => plans.find((p) => p.id === id)!;
const [free, pro, team] = [plan("free"), plan("pro"), plan("team")];

export type Doubt = {
  id: string;
  /** Short name shown next to the pixel icon. */
  topic: string;
  question: string;
  /** The one figure that answers it at a glance. */
  figure: string;
  figureNote: string;
  answer: string;
  /** A real snippet from the SDK readmes, or plain facts for the topics without code. */
  code: readonly string[];
  codeLabel: string;
  href: string;
  linkLabel: string;
  icon: readonly string[];
};

// 12x12 sprites: "#" takes the text colour, "y" is yellow (drawn black where yellow is spent elsewhere).
const CLOCK = ["....####....", "..##....##..", ".#........#.", ".#...#....#.", "#....#.....#", "#....###...#", "#..........#", "#..........#", ".#........#.", ".#........#.", "..##....##..", "....####...."];
const PIN = ["....####....", "...#....#...", "..#..##..#..", "..#.#..#.#..", "..#..##..#..", "...#....#...", "...#....#...", "....#..#....", "....#..#....", ".....##.....", "............", "..########.."];
const COIN = ["............", "....####....", "..##....##..", ".#...##...#.", ".#..#.....#.", ".#...##...#.", ".#.....#..#.", ".#..###...#.", "..##....##..", "....####....", "............", "............"];
const OPEN = ["............", "..##....##..", ".#........#.", "#..........#", "#..#....#..#", "#..#....#..#", "#..........#", ".#........#.", "..##....##..", "............", "....####....", "............"];
const PLUG = ["...#....#...", "...#....#...", "...#....#...", "..########..", "..#......#..", "..#......#..", "...#....#...", "....####....", ".....##.....", ".....##.....", "......#.....", "......####.."];

// Every answer is grounded in the repo: the SDK readmes for overhead, content capture and
// frameworks, the security page for where data lives, src/lib/pricing-plans.ts for prices.
export const DOUBTS: readonly Doubt[] = [
  {
    id: "overhead", topic: "Speed", question: "Will it slow my agent down?", figure: "0.02 ms", figureNote: "per step, TypeScript",
    answer: "No. Recording a step adds about 0.02 ms in TypeScript and 0.08 ms in Python. Spans are sent in the background, and a dead network never blocks your code.",
    code: ["// spans leave in the background", "await flush(); // only in serverless, before you return"], codeLabel: "TypeScript SDK", href: "/docs/typescript", linkLabel: "SDK docs", icon: CLOCK,
  },
  {
    id: "data", topic: "Your data", question: "Where does my data go?", figure: "Frankfurt", figureNote: "where traces are stored",
    answer: "Traces are stored in a database we run in Frankfurt, Germany. Queued span events pass through a service in the US. Emails, card numbers and API keys are removed before anything leaves the EU region, and you can keep message text out entirely.",
    code: ["// record timings, tokens and cost, no message text", "new UncoilClient({ captureContent: false });"], codeLabel: "TypeScript SDK", href: "/security", linkLabel: "How data is handled", icon: PIN,
  },
  {
    id: "pricing", topic: "Price", question: "What does it cost?", figure: "$0", figureNote: `${free.spans} spans a month`,
    answer: `${free.name} is ${free.spans} spans a month with no card. ${pro.name} is $${pro.monthly} and ${team.name} $${team.monthly} a month. A span is one step: a model call, a tool call, a retrieval. You are never billed extra.`,
    code: [`${free.name.padEnd(5)} $0    ${free.spans} spans`, `${pro.name.padEnd(5)} $${pro.monthly}   ${pro.spans} spans`, `${team.name.padEnd(5)} $${team.monthly}   ${team.spans} spans`], codeLabel: "Plans, per month", href: "/pricing", linkLabel: "Pricing", icon: COIN,
  },
  {
    id: "open", topic: "Open source", question: "Is the code open?", figure: "MIT", figureNote: "license, on GitHub",
    answer: "Yes. All of Uncoil is public on GitHub under the MIT license, and the docs cover running it yourself.",
    code: ["git clone https://github.com/Uncoil-dev/Uncoil"], codeLabel: "Terminal", href: "https://github.com/Uncoil-dev/Uncoil", linkLabel: "Code on GitHub", icon: OPEN,
  },
  {
    id: "stack", topic: "Your stack", question: "Will it work with my framework?", figure: "1 line", figureNote: "to start tracing",
    answer: "One init() call traces every OpenAI and Anthropic call. LangChain, LangGraph, the Vercel AI SDK, the OpenAI Agents SDK, Mastra and the Claude Agent SDK take one line each. Anything that sends OpenTelemetry works too.",
    code: ['import { init } from "@uncoil.dev/sdk";', "init();"], codeLabel: "TypeScript · Python has uncoil.init()", href: "/integrations", linkLabel: "All integrations", icon: PLUG,
  },
];
