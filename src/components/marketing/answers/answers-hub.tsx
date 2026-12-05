import Link from "next/link";
import { answers } from "@/lib/answers";
import { AFTER_HEADLINE, BODY, H2, H3, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { AnswerPicker } from "./answer-picker";
import { answerFormats } from "./answer-data";

function Eyebrow({ children, ink }: { children: string; ink?: boolean }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className={`size-2 ${ink ? "bg-[#090909]" : "bg-[#f4d44d]"}`} aria-hidden="true" />
      {children}
    </p>
  );
}

/** Which question is yours: pick one and read its short answer without leaving the page. */
export function PickQuestion() {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION}`} aria-labelledby="pick-q">
      <div className={WRAP}>
        <Eyebrow>{`${answers.length} questions`}</Eyebrow>
        <h2 id="pick-q" className={`mt-6 max-w-4xl ${H2}`}>Which one is yours?</h2>
        <div className={AFTER_HEADLINE}>
          <AnswerPicker items={answers} />
        </div>
      </div>
    </section>
  );
}

const PARTS = [
  ["Question", "Worded the way people type it into a search box."],
  ["Short answer", "One or two sentences. Enough to decide if you need more."],
  ["Steps, code or a table", "Only when the question needs one."],
  ["Points", "Short facts that back the answer up."],
  ["Docs link", "The page that goes further."],
] as const;

/** What is on every answer page, drawn from the page that has the most. */
export function AnswerAnatomy() {
  const sample = answers.find((a) => a.slug === "trace-a-multi-agent-system") ?? answers[0];
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="anatomy">
      <div className={WRAP}>
        <Eyebrow ink>Inside an answer</Eyebrow>
        <h2 id="anatomy" className={`mt-6 max-w-4xl ${H2}`}>Short first, detail after.</h2>
        <div className={`grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start ${AFTER_HEADLINE}`}>
          <ol className="grid gap-3" aria-label="Parts of an answer page">
            {PARTS.map(([name, line], i) => (
              <li key={name} className={`flex gap-4 border-2 border-[#090909] p-4 ${i === 1 ? "bg-[#f4d44d] shadow-[6px_6px_0_0_#090909]" : ""}`}>
                <span className={`mt-1 ${LABEL}`}>{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <p className="font-mono text-xs font-medium uppercase tracking-[0.1em]">{name}</p>
                  <p className="mt-1 text-[15px] leading-6 opacity-80">{line}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="border-2 border-[#090909] bg-[#090909] p-6 text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d] md:p-8">
            <p className={`${LABEL} opacity-60`}>Example page</p>
            <p className={`mt-3 ${H3}`}>{sample.title}</p>
            <p className={`mt-5 opacity-80 ${BODY}`}>{sample.question}</p>
            <p className={`mt-6 text-[#f4d44d] ${LABEL}`}>{answerFormats(sample).join(" · ")}</p>
            <Link href={`/answers/${sample.slug}`} className="mt-6 inline-block font-mono text-xs uppercase tracking-[0.14em] underline underline-offset-4 hover:text-[#f4d44d]">Read it</Link>
          </div>
        </div>
      </div>
    </section>
  );
}

const PATHS = [
  ["/docs", "Docs", "Setup, SDKs and reference."],
  ["/blog/ai-agent-observability-complete-guide", "The guide", "The whole topic in one long read."],
  ["/product/trace-viewer", "Trace viewer", "See what a traced run looks like."],
] as const;

/** Where to go when the question is not on the list. */
export function GoDeeper() {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION}`} aria-labelledby="deeper">
      <div className={WRAP}>
        <Eyebrow>Not listed?</Eyebrow>
        <h2 id="deeper" className={`mt-6 max-w-4xl ${H2}`}>Go deeper.</h2>
        <ul className={`grid gap-5 md:grid-cols-3 ${AFTER_HEADLINE}`}>
          {PATHS.map(([href, name, line]) => (
            <li key={href}>
              <Link href={href} className="block h-full border-2 border-[#eceae3] p-6 shadow-[6px_6px_0_0_#f4d44d] transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]">
                <p className={H3}>{name}</p>
                <p className="mt-4 text-[15px] leading-6 opacity-75">{line}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
