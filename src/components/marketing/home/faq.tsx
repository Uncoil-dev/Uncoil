import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { BACKUP_DAYS } from "@/lib/data-locations";
import { plans } from "@/lib/pricing-plans";
import { KEEP_DAYS } from "@/lib/retention";
import { Eyebrow } from "./eyebrow";
import { AFTER_EYEBROW, LABEL, WRAP } from "./ui";

const plan = (id: string) => plans.find((p) => p.id === id)!;
const [free, pro, team] = [plan("free"), plan("pro"), plan("team")];

// Each answer is grounded in the repo: the SDK READMEs for setup, the /security page for where
// data lives, and src/lib/pricing-plans.ts for retention and seats.
export const FAQS: readonly (readonly [string, string])[] = [
  ["What is a span?", "One recorded step in a run: a model call, a tool call, a retrieval. Plans are sized by spans per month."],
  ["Do I have to rewrite my agent?", "No. Call init() once at startup and every OpenAI and Anthropic call is traced, with no client wrapping; in Python that covers LangChain and LangGraph too. In TypeScript, LangChain takes one callback handler and the Vercel AI SDK one middleware."],
  ["Where is my data kept?", "Traces, the event queue and the cache run on a server we operate ourselves in Lauterbourg, France. Account data is in Ireland. A span stays in the EU from the moment it reaches Uncoil until it is stored, and email, phone, card, SSN and API-key patterns in its inputs and outputs are removed first. The security page shows where each kind of data goes."],
  ["How long are traces kept?", `${free.retention} on ${free.name}, ${pro.retention} on ${pro.name} and ${team.retention} on ${team.name}. Enterprise sets its own retention. Any run you press Keep run on stays ${KEEP_DAYS} days on every plan.`],
  ["Does it take OpenTelemetry?", "Yes. If your framework already emits spans, point an OTLP HTTP JSON exporter at Uncoil with your project key. The integrations docs show the endpoint."],
  ["Is the code open?", "Yes. The code is public on GitHub under the MIT license, and the docs cover self-hosting."],
  ["Can I export or delete my data?", `Yes. A project admin can download one JSON file with a project's traces, scores, alerts, comments, prompts and datasets, and can delete the project. Deleting removes its traces and records and stops its API key. Encrypted backups roll off within ${BACKUP_DAYS} days.`],
  ["Can my team look at the same runs?", `Yes. ${pro.name} has room for ${pro.members} members and ${team.name} for ${team.members}, all looking at the same projects and traces.`],
];

/** A pixel plus that turns into a minus when its question is open. */
function Toggle() {
  return (
    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" className="size-[14px] shrink-0 md:size-[21px]" aria-hidden="true">
      <rect y="3" width="7" height="1" fill="currentColor" />
      <rect x="3" width="1" height="7" fill="currentColor" className="origin-center transition-transform duration-300 ease-out [transform-box:fill-box] group-open:scale-y-0 motion-reduce:transition-none" />
    </svg>
  );
}

/** The long read on agent observability, linked beside the docs for readers who want the whole picture. */
const GUIDE = "/blog/ai-agent-observability-complete-guide";

// Top-level sections of the public site. Other paths in an answer, such as an API's "/v1",
// stay plain text so they never become links to pages that do not exist.
const SITE_SECTIONS = "about|answers|best-llm-observability-tools|blog|changelog|compare|contact|cookie-policy|docs|health-report|how-we-work|integrations|pricing|privacy|product|rate-limits|roadmap|security|startups|status|switch|terms|tools";
const SITE_PATH = new RegExp(`((?<=^|[\\s(])\\/(?:${SITE_SECTIONS})(?:\\/[a-z0-9][a-z0-9\\-/#]*[a-z0-9])?(?![a-z0-9\\-]))`, "g");

/** Site paths in an answer ("/docs/evaluation") become links; the rest stays plain text. */
export function linkPaths(text: string): ReactNode[] {
  return text.split(SITE_PATH).map((part, i) =>
    i % 2 ? (
      <Link key={i} href={part} className="underline underline-offset-4 hover:text-black">
        {part}
      </Link>
    ) : (
      part
    ),
  );
}

/** The homepage's questions by default; another page passes its own `items` and `title`, and either its own eyebrow number `n` or no eyebrow. */
export function Faq({ items = FAQS, title = "Quick answers.", eyebrow = true, n = "08" }: { items?: readonly (readonly [string, string])[]; title?: string; eyebrow?: boolean; n?: string } = {}) {
  return (
    <section id="faq" className="scroll-mt-16 px-5 py-10 text-[#090909] md:px-10 md:py-14" aria-labelledby="mix-faq-title">
      <div className={WRAP}>
        {eyebrow && <Eyebrow n={n} on="cream">Questions</Eyebrow>}
        {/* Compact: the heading and docs link on one line, the questions in two columns below. */}
        <div className={`${eyebrow ? AFTER_EYEBROW : ""} flex flex-wrap items-end justify-between gap-x-10 gap-y-3`}>
          <h2 id="mix-faq-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em]">{title}</h2>
          <div className="flex flex-wrap gap-x-8">
            <Link href={GUIDE} className={`inline-flex min-h-11 w-fit items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>
              The full guide <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
            <Link href="/docs" className={`inline-flex min-h-11 w-fit items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>
              More in the docs <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
        <div className="mt-8 grid items-start gap-x-12 border-t border-[#090909] md:grid-cols-2">
          {items.map(([q, a], i) => (
            <details
              key={q}
              // The answer slides open and shut: the details' content box animates its height where
              // the browser can (it simply snaps open elsewhere), and the text fades in with it.
              className="group border-b border-black/25 [interpolate-size:allow-keywords] [&::details-content]:h-0 [&::details-content]:overflow-hidden [&::details-content]:transition-[height,content-visibility] [&::details-content]:duration-300 [&::details-content]:ease-out [&::details-content]:[transition-behavior:allow-discrete] motion-reduce:[&::details-content]:transition-none open:[&::details-content]:h-auto"
            >
              <summary className="flex cursor-pointer list-none items-center gap-3 py-3.5 marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] [&::-webkit-details-marker]:hidden">
                <span className="w-6 shrink-0 font-mono text-[10px] text-black/50 group-open:text-black">{String(i + 1).padStart(2, "0")}</span>
                <span className="flex-1 font-pixel text-[clamp(1.15rem,1.6vw,1.4rem)] leading-[1.1] tracking-[-0.04em]">
                  <span className="bg-[linear-gradient(#f4d44d,#f4d44d)] bg-[length:0%_45%] bg-left-bottom bg-no-repeat transition-[background-size] duration-300 group-open:bg-[length:100%_45%] group-hover:bg-[length:100%_45%]">{q}</span>
                </span>
                <Toggle />
              </summary>
              <p className="translate-y-1 pb-4 pl-9 text-[15px] leading-6 text-black/75 opacity-0 transition-[opacity,translate] duration-300 ease-out group-open:translate-y-0 group-open:opacity-100 motion-reduce:transition-none">{linkPaths(a)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
