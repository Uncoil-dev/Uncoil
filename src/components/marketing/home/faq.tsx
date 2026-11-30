import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BACKUP_DAYS } from "@/lib/data-locations";
import { plans } from "@/lib/pricing-plans";
import { Eyebrow } from "./eyebrow";
import { AFTER_EYEBROW, H2, LABEL, SECTION, WRAP } from "./ui";

const plan = (id: string) => plans.find((p) => p.id === id)!;
const [free, pro, team] = [plan("free"), plan("pro"), plan("team")];

// Each answer is grounded in the repo: the SDK READMEs for setup, the /security page for where
// data lives, and src/lib/pricing-plans.ts for retention and seats.
export const FAQS: readonly (readonly [string, string])[] = [
  ["What is a span?", "One recorded step in a run: a model call, a tool call, a retrieval. Plans are sized by spans per month."],
  ["Do I have to rewrite my agent?", "No. Call init() once at startup and every OpenAI and Anthropic call is traced, with no client wrapping; in Python that covers LangChain and LangGraph too. In TypeScript, LangChain takes one callback handler and the Vercel AI SDK one middleware."],
  ["Where is my data kept?", "Traces are stored in a database we run ourselves in Frankfurt, Germany. Queued span events pass through a service in the United States, so there is no claim of end-to-end EU residency. Email, phone, card, SSN and API-key patterns are removed before they leave the EU region. The security page lists every place."],
  ["How long are traces kept?", `${free.retention} on ${free.name}, ${pro.retention} on ${pro.name} and ${team.retention} on ${team.name}. Enterprise sets its own retention.`],
  ["Does it take OpenTelemetry?", "Yes. If your framework already emits spans, point an OTLP HTTP JSON exporter at Uncoil with your project key. The integrations docs show the endpoint."],
  ["Is the code open?", "Yes. The code is public on GitHub under the MIT license, and the docs cover self-hosting."],
  ["Can I export or delete my data?", `Yes. A project admin can download one JSON file with a project's traces, scores, alerts, comments, prompts and datasets, and can delete the project. Deleting removes its traces and records and stops its API key. Encrypted backups roll off within ${BACKUP_DAYS} days.`],
  ["Can my team look at the same runs?", `Yes. ${pro.name} has room for ${pro.members} members and ${team.name} for ${team.members}, all looking at the same projects and traces.`],
];

/** A pixel plus that turns into a minus when its question is open. */
function Toggle() {
  return (
    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" className="size-[21px] shrink-0 md:size-[28px]" aria-hidden="true">
      <rect y="3" width="7" height="1" fill="currentColor" />
      <rect x="3" width="1" height="7" fill="currentColor" className="group-open:hidden" />
    </svg>
  );
}

export function Faq() {
  return (
    <section id="faq" className={`scroll-mt-16 bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="mix-faq-title">
      <div className={WRAP}>
        <Eyebrow n="08" on="cream">Questions</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16`}>
          <div className="flex flex-col">
            <h2 id="mix-faq-title" className={H2}>Quick answers.</h2>
            <Link href="/docs" className={`mt-6 inline-flex min-h-11 w-fit items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>
              More in the docs <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="border-t border-[#090909]">
            {FAQS.map(([q, a], i) => (
              <details key={q} className="group border-b border-black/25">
                <summary className="flex cursor-pointer list-none items-center gap-4 py-4 marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] md:gap-6 [&::-webkit-details-marker]:hidden">
                  <span className="w-7 shrink-0 font-mono text-[10px] text-black/50 group-open:text-black">{String(i + 1).padStart(2, "0")}</span>
                  <span className="flex-1 font-pixel text-[clamp(1.35rem,2.4vw,2rem)] leading-[1.05] tracking-[-0.05em]">
                    <span className="bg-[linear-gradient(#f4d44d,#f4d44d)] bg-[length:0%_45%] bg-left-bottom bg-no-repeat transition-[background-size] duration-300 group-open:bg-[length:100%_45%] group-hover:bg-[length:100%_45%]">{q}</span>
                  </span>
                  <Toggle />
                </summary>
                <p className="max-w-2xl pb-6 pl-11 text-base leading-7 text-black/75 md:pl-[3.25rem]">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
