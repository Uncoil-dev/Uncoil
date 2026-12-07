import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { TOOL_LINKS } from "../links";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, H2, LABEL, SECTION, WRAP } from "../ui";

const GROUPS: readonly { title: string; note: string; names: readonly (keyof typeof TOOL_LINKS)[] }[] = [
  { title: "Languages", note: "SDKs for two, plain HTTP for the rest.", names: ["TypeScript", "Python", "HTTP"] },
  { title: "Model providers", note: "Traced after one init() call.", names: ["OpenAI", "Anthropic"] },
  { title: "Agent frameworks", note: "A handler or middleware, a few lines.", names: ["LangChain", "LangGraph", "Vercel AI SDK"] },
  { title: "Standards", note: "Already emit spans? Send them as OTLP HTTP JSON.", names: ["OpenTelemetry"] },
];

/** The stacks the SDKs and the API cover, in four boxes. Each name links to its setup page. */
export function Stack() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="stack-title">
      <div className={WRAP}>
        <Eyebrow n="05" on="cream">Works with</Eyebrow>
        <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
          <h2 id="stack-title" className={`max-w-[15ch] ${H2}`}>Works with what you already run.</h2>
          <p className={`max-w-sm text-black/75 ${BODY}`}>Each name opens its setup page.</p>
        </div>
        <ul className={`${AFTER_HEADLINE} grid gap-5 md:grid-cols-2`}>
          {GROUPS.map((g, i) => (
            <li key={g.title} className={`border-2 border-[#090909] p-6 ${i === 0 ? "bg-[#090909] text-[#eceae3]" : ""}`}>
              <p className={`${LABEL} ${i === 0 ? "text-[#f4d44d]" : "text-black/55"}`}>{String(i + 1).padStart(2, "0")}</p>
              <h3 className="mt-3 text-2xl leading-8">{g.title}</h3>
              <p className={`mt-1 text-base leading-7 ${i === 0 ? "text-[#eceae3]/75" : "text-black/65"}`}>{g.note}</p>
              <p className="mt-5 flex flex-wrap gap-2">
                {g.names.map((n) => (
                  <Link key={n} href={TOOL_LINKS[n]} className={`border px-3 py-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${LABEL} ${i === 0 ? "border-[#eceae3] hover:bg-[#f4d44d] hover:text-black focus-visible:outline-[#f4d44d]" : "border-[#090909] hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-[#090909]"}`}>{n}</Link>
                ))}
              </p>
            </li>
          ))}
        </ul>
        <Link href="/integrations" className={`mt-8 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>See every integration <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
    </section>
  );
}
