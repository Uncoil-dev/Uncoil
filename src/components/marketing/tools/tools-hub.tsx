import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { spritePaths } from "@/components/marketing/home/kit";
import { AFTER_HEADLINE, BODY, H2, H3, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { toolPath, tools, type ToolEntry } from "@/lib/tools/registry";
import { JOBS } from "./tool-jobs";
import { TOOL_ICONS, TOOL_ICON_SIZE } from "./tool-icons";

const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]";

export function ToolIcon({ slug, size = 56 }: { slug: string; size?: number }) {
  const { cream, yellow } = spritePaths(TOOL_ICONS[slug] ?? []);
  return (
    <svg viewBox={`0 0 ${TOOL_ICON_SIZE} ${TOOL_ICON_SIZE}`} width={size} height={size} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

function Tile({ tool, wide }: { tool: ToolEntry; wide: boolean }) {
  return (
    <Link href={toolPath(tool.slug)} className={`group flex h-full gap-5 border-2 border-[#eceae3] bg-[#090909] p-5 text-[#eceae3] shadow-[6px_6px_0_0_#eceae3] transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] ${wide ? "flex-col sm:flex-row sm:items-center sm:gap-8 sm:p-7" : "flex-col"} ${ring}`}>
      <ToolIcon slug={tool.slug} size={wide ? 72 : 56} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`font-pixel leading-[0.95] tracking-[-0.05em] ${wide ? "text-[clamp(1.7rem,3vw,2.4rem)]" : "text-[1.55rem]"}`}>{tool.name}</span>
        <span className={`mt-2 opacity-75 ${wide ? "max-w-xl text-base leading-7" : "text-sm leading-6"}`}>{tool.blurb}</span>
        <span className={`mt-4 inline-flex items-center gap-2 ${LABEL}`}>Open <ArrowRight className="size-3.5" aria-hidden="true" /></span>
      </span>
    </Link>
  );
}

/** Section 1: pick the job, then the tool. Each group is a row with its own question. */
export function ToolFinder() {
  return (
    <section id="tools" className={`bg-[#090909] text-[#eceae3] ${SECTION}`} aria-labelledby="finder-h">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#f4d44d]" aria-hidden="true" />{tools.length} free tools · no sign-up</p>
        <h2 id="finder-h" className={`mt-8 md:mt-10 ${H2}`}>What are you trying to do?</h2>
        <div className={`${AFTER_HEADLINE} space-y-14 md:space-y-20`}>
          {JOBS.map((job) => {
            const items = tools.filter((t) => t.group === job.group);
            if (items.length === 0) return null;
            const solo = items.length === 1;
            return (
              <div key={job.group} className="grid gap-6 lg:grid-cols-[minmax(0,0.34fr)_minmax(0,1fr)] lg:gap-12">
                <div>
                  <p className={`text-[#f4d44d] ${LABEL}`}>{job.group} · {items.length}</p>
                  <h3 className={`mt-3 ${H3}`}>{job.question}</h3>
                  <p className="mt-3 max-w-xs text-base leading-7 opacity-70">{job.line}</p>
                </div>
                <ul className={`grid gap-6 ${solo ? "" : items.length % 3 === 0 ? "sm:grid-cols-2 xl:grid-cols-3" : "sm:grid-cols-2"}`}>
                  {items.map((t) => (
                    <li key={t.slug}><Tile tool={t} wide={solo} /></li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

const Step = ({ n, title, body, hot = false }: { n: string; title: string; body: string; hot?: boolean }) => (
  <li className={`flex-1 border-2 p-5 ${hot ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-[#eceae3]"}`}>
    <p className={`${LABEL} ${hot ? "" : "opacity-60"}`}>{n}</p>
    <p className="mt-3 font-pixel text-[1.6rem] leading-[0.95] tracking-[-0.05em]">{title}</p>
    <p className="mt-2 text-sm leading-6 opacity-80">{body}</p>
  </li>
);

/** Section 2: what happens to what you paste. Only the status page makes a network call. */
export function PasteSafety() {
  const local = tools.filter((t) => t.slug !== "ai-api-status").length;
  return (
    <section className={`border-t-2 border-[#eceae3]/25 bg-[#090909] text-[#eceae3] ${SECTION}`} aria-labelledby="safe-h">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#f4d44d]" aria-hidden="true" />Your data</p>
        <h2 id="safe-h" className={`mt-8 md:mt-10 ${H2}`}>Paste a real log. It stays put.</h2>
        <p className={`mt-6 max-w-2xl opacity-80 ${BODY}`}>{local} of the {tools.length} tools work on your device. The only one that goes online is AI API status, and it sends nothing of yours.</p>
        <ol className={`${AFTER_HEADLINE} flex flex-col gap-4 md:flex-row md:items-stretch`}>
          <Step n="1 · You" title="Paste a log, prompt or JSON" body="Text you would not want on someone else's server." />
          <li aria-hidden="true" className="hidden items-center font-pixel text-4xl text-[#f4d44d] md:flex">→</li>
          <Step n="2 · Your browser" title="The tool does the work" body="Counting, checking and fixing run in the page you have open." hot />
          <li aria-hidden="true" className="hidden items-center font-pixel text-4xl text-[#f4d44d] md:flex">→</li>
          <Step n="3 · Your screen" title="The result appears" body="Sent to Uncoil: nothing. Close the tab and it is gone." />
        </ol>
      </div>
    </section>
  );
}

/** Section 3: the step from a one-off check to watching every run, in the tools' own words. */
export function CheckVersusTrack() {
  const picks = ["agent-log-checker", "token-counter", "rate-limit-calculator", "json-fixer"].map((s) => tools.find((t) => t.slug === s)).filter((t): t is ToolEntry => !!t);
  return (
    <section className={`border-t-2 border-[#eceae3]/25 bg-[#090909] text-[#eceae3] ${SECTION}`} aria-labelledby="track-h">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#f4d44d]" aria-hidden="true" />After the check</p>
        <h2 id="track-h" className={`mt-8 md:mt-10 ${H2}`}>One paste, or every run?</h2>
        <div className={`${AFTER_HEADLINE} border-2 border-[#eceae3] shadow-[8px_8px_0_0_#eceae3]`}>
          <div className={`hidden grid-cols-[minmax(0,0.4fr)_minmax(0,1fr)] border-b-2 border-[#eceae3] bg-[#eceae3] text-[#090909] md:grid ${LABEL}`}>
            <p className="p-4">The tool, once</p>
            <p className="border-l-2 border-[#090909] p-4">Uncoil, on every run</p>
          </div>
          <ul>
            {picks.map((t, i) => (
              <li key={t.slug} className={`grid md:grid-cols-[minmax(0,0.4fr)_minmax(0,1fr)] ${i > 0 ? "border-t-2 border-[#eceae3]/40" : ""}`}>
                <Link href={toolPath(t.slug)} className={`group flex items-center gap-4 p-5 hover:bg-[#eceae3] hover:text-[#090909] ${ring}`}>
                  <ToolIcon slug={t.slug} size={44} />
                  <span className="font-pixel text-[1.4rem] leading-[0.95] tracking-[-0.05em]">{t.name}</span>
                </Link>
                <p className="px-5 pb-5 text-base leading-7 opacity-85 md:border-l-2 md:border-[#eceae3]/40 md:p-5">{t.trackLine}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
