import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { answers } from "@/lib/answers";
import { appHref } from "@/lib/app-links";
import { BODY, H2, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { TOPICS, answersFor, extras, firstSentence } from "./topics";

const box = "border-2 border-[#eceae3] shadow-[6px_6px_0_0_#eceae3]";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]";

/** Which answer is mine: the answers sorted under the three decisions a visitor is making. */
export function AnswerFinder() {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <p className={`${LABEL} text-[#f4d44d]`}>Find yours / {answers.length} answers</p>
        <h2 className={`${H2} mt-6 max-w-4xl`}>Start with what you are deciding</h2>
        <div className="mt-10 grid gap-10 md:mt-14 lg:grid-cols-3 lg:gap-8">
          {TOPICS.map((t, ti) => (
            <div key={t.id} id={t.id}>
              <div className="flex items-baseline justify-between gap-4 border-b-2 border-[#eceae3] pb-3">
                <h3 className="font-pixel text-3xl leading-none tracking-[-0.05em] md:text-4xl">{t.name}</h3>
                <span className={`${LABEL} text-[#eceae3]/60`}>{answersFor(t).length}</span>
              </div>
              <p className="mt-3 font-mono text-xs text-[#eceae3]/65">{t.asks}</p>
              <ul className="mt-6 space-y-6">
                {answersFor(t).map((a, i) => {
                  const lead = ti === 0 && i === 0;
                  return (
                    <li key={a.slug}>
                      <Link
                        href={`/answers/${a.slug}`}
                        className={`group block p-5 transition-colors ${box} ${ring} ${lead ? "bg-[#f4d44d] text-black hover:bg-[#eceae3]" : "bg-[#090909] hover:bg-[#eceae3] hover:text-black"}`}
                      >
                        <h4 className="font-sans text-lg font-medium leading-6">{a.question}</h4>
                        <p className={`mt-3 text-sm leading-6 ${lead ? "text-black/75" : "opacity-70"}`}>{firstSentence(a)}</p>
                        <p className="mt-4 flex items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-[0.16em]">
                          <span className="opacity-60">{extras(a).join(" / ")}</span>
                          <ArrowRight className="size-4" aria-hidden="true" />
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** What is inside an answer: one real answer taken apart, each part labelled. */
export function AnswerAnatomy() {
  const a = answers.find((x) => x.slug === "trace-a-multi-agent-system") ?? answers[0];
  const sample = (a.code?.[0]?.text ?? "").split("\n").slice(0, 9).join("\n");
  const parts = [
    ["1", "The question", "Worded the way people type it into a search box."],
    ["2", "The short answer", "One or two sentences, up front, before any detail."],
    ["3", "Steps, code or a table", "The working detail, only when the answer needs it."],
    ["4", "Links to the docs", "Every answer ends on the page that covers it fully."],
  ] as const;
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`}>
      <div className={`${WRAP} grid gap-12 grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] lg:items-center`}>
        <div className="min-w-0 border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[8px_8px_0_0_#090909]" role="img" aria-label={`An example answer, "${a.question}", with its question, short answer, steps, code and links labelled`}>
          <p className="border-b-2 border-[#eceae3]/30 p-5 font-pixel text-2xl leading-[1] tracking-[-0.04em] md:text-3xl">{a.question}</p>
          <p className="bg-[#f4d44d] p-5 text-sm leading-6 text-black md:text-base md:leading-7">{a.answer}</p>
          <ol className="grid gap-px bg-[#eceae3]/20 sm:grid-cols-2">
            {(a.steps ?? []).slice(0, 4).map((s, i) => (
              <li key={s.heading} className="bg-[#090909] p-4 font-mono text-[11px] leading-5">
                <span className="text-[#f4d44d]">{String(i + 1).padStart(2, "0")}</span> {s.heading}
              </li>
            ))}
          </ol>
          <pre className="overflow-x-auto border-t-2 border-[#eceae3]/30 p-5 font-mono text-[11px] leading-5 text-[#eceae3]/85" tabIndex={0}>{sample}</pre>
          <p className="border-t-2 border-[#eceae3]/30 p-4 font-mono text-[10px] uppercase tracking-[0.16em] text-[#f4d44d]">Read next / {a.related[0]?.label ?? a.link.label}</p>
        </div>
        <div className="min-w-0">
          <p className={`${LABEL} opacity-60`}>Inside an answer</p>
          <h2 className={`${H2} mt-6`}>Short first, detail after</h2>
          <ol className="mt-8 space-y-5">
            {parts.map(([n, h, b]) => (
              <li key={n} className="grid grid-cols-[2.5rem_1fr] gap-4 border-t-2 border-[#090909] pt-4">
                <span className="font-pixel text-3xl leading-none">{n}</span>
                <span><span className="block font-mono text-xs font-medium uppercase tracking-[0.12em]">{h}</span><span className={`mt-1 block text-sm leading-6 opacity-75 md:text-base`}>{b}</span></span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

const NEXT = [
  { href: "/docs", name: "Browse the docs", body: "Every answer links here. The docs cover SDKs, OpenTelemetry and self-hosting in full." },
  { href: "/blog/ai-agent-observability-complete-guide", name: "Read the complete guide", body: "The long version: what to record, how to read a trace and what to alert on." },
  { href: "/contact", name: "Ask us directly", body: "If your question is not listed, send it and a person replies." },
] as const;

/** Where to go when the question is not listed. */
export function NotListed() {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION} pb-20 md:pb-24`}>
      <div className={WRAP}>
        <p className={`${LABEL} text-[#f4d44d]`}>Not listed</p>
        <h2 className={`${H2} mt-6 max-w-3xl`}>Your question is not here?</h2>
        <ul className="mt-10 grid gap-8 md:mt-14 md:grid-cols-3">
          {NEXT.map((n, i) => (
            <li key={n.href}>
              <Link href={n.href} className={`group flex h-full flex-col justify-between gap-8 p-6 transition-colors ${box} ${ring} hover:bg-[#eceae3] hover:text-black`}>
                <span>
                  <span className="block font-pixel text-5xl leading-none text-[#f4d44d] group-hover:text-black">{String(i + 1).padStart(2, "0")}</span>
                  <span className="mt-5 block font-sans text-xl font-medium">{n.name}</span>
                  <span className="mt-2 block text-sm leading-6 opacity-70">{n.body}</span>
                </span>
                <ArrowRight className="size-5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
        <p className={`${BODY} mt-10 max-w-xl text-[#eceae3]/70`}>
          Or <Link href={appHref("/demo/project")} className="underline decoration-[#f4d44d] decoration-2 underline-offset-4">open the live demo</Link> and read a real trace yourself.
        </p>
      </div>
    </section>
  );
}
