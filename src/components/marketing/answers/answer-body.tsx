import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Answer } from "@/lib/answers";
import { answers } from "@/lib/answers";
import { GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, H2, LABEL, WRAP, primary } from "@/components/marketing/home/ui";
import { answerFormats, moreAnswers } from "./answer-data";
import { answerScreen } from "./answer-screens";
import { AnswerPicture } from "./answer-picture";
import { Stop } from "./answers-hub";

const QUESTION = "font-pixel normal-case text-[clamp(2.3rem,4.6vw,4.6rem)] leading-[0.92] tracking-[-0.06em] text-balance";
const ANSWER = "text-lg leading-8 md:text-[1.375rem] md:leading-9";

/** The question with its own question mark in yellow, as the headline full stop is elsewhere. */
function Question({ text }: { text: string }) {
  const end = text.endsWith("?") ? "?" : "";
  return (
    <h1 className={QUESTION}>
      {end ? text.slice(0, -1) : text}
      {end && <Stop mark="?" />}
    </h1>
  );
}

/**
 * The question and its short answer first, in big type. When a real screen shows the answer, it
 * hangs off a small dark panel beside it; when none does, the answer itself sits on that panel.
 */
export function AnswerTop({ a }: { a: Answer }) {
  const screen = answerScreen(a.slug);
  const more = (
    <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
      <Link href={a.link.href} className={`w-full sm:w-auto ${primary("cream")}`}>
        {a.link.label} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </Link>
      <a href="#detail" className="inline-flex min-h-11 whitespace-nowrap items-center px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/75 underline decoration-[#090909]/30 underline-offset-4 hover:text-[#090909]">
        The detail: {answerFormats(a).join(" · ")}
      </a>
    </div>
  );
  return (
    <PaperGround marks="askTop" rich>
      <section className="px-5 pb-16 pt-10 md:px-10 md:pb-20 md:pt-14" aria-label="Short answer">
        <div className={WRAP}>
          <Link href="/answers" className={`inline-flex min-h-11 items-center gap-2 ${LABEL} text-[#090909]/70 hover:text-[#090909]`}>
            <ArrowLeft className="size-3.5" aria-hidden="true" /> All answers
          </Link>
          {screen ? (
            <div className="mt-6 grid gap-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-14">
              <div>
                <Question text={a.question} />
                <p className={`mt-7 max-w-[36rem] ${ANSWER}`}>{a.answer}</p>
                {more}
              </div>
              <AnswerPicture screen={screen} />
            </div>
          ) : (
            <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end lg:gap-14">
              <div>
                <Question text={a.question} />
                {more}
              </div>
              <div className="border-2 border-[#090909] bg-[#090909] p-7 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-10">
                <p className={`${LABEL} text-[#eceae3]/60`}>Short answer</p>
                <p className={`mt-4 ${ANSWER}`}>{a.answer}</p>
              </div>
            </div>
          )}
        </div>
      </section>
    </PaperGround>
  );
}

function Part({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <div id={id} className="min-w-0 scroll-mt-24">
      <h2 className="font-pixel text-[clamp(1.7rem,2.6vw,2.4rem)] normal-case leading-none tracking-[-0.05em]">{title}</h2>
      <div className="mt-6">{children}</div>
    </div>
  );
}

/** The long form, as one readable column on the paper: steps, code, table and the points behind the answer. */
export function AnswerDetail({ a }: { a: Answer }) {
  const rail = [a.steps && ["steps", "Steps"], a.code && ["code", "Code"], a.table && ["table", "Table"], ["points", "Why"]].filter(Boolean) as [string, string][];
  return (
    <PaperGround marks="askRead">
      <section id="detail" className="scroll-mt-16 px-5 pb-20 pt-14 md:px-10 md:pb-24 md:pt-16" aria-label="Detail">
        <div className={`${WRAP} grid gap-10 lg:grid-cols-[200px_minmax(0,46rem)] lg:gap-20`}>
          <nav aria-label="On this page" className="lg:sticky lg:top-24 lg:self-start">
            <p className={`${LABEL} text-[#090909]/60`}>On this page</p>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 lg:grid lg:border-l-2 lg:border-[#090909]">
              {rail.map(([id, name]) => (
                <li key={id}>
                  <a href={`#${id}`} className="inline-flex min-h-10 items-center font-mono text-[11px] uppercase tracking-[0.14em] underline-offset-4 hover:underline lg:pl-4">{name}</a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="grid min-w-0 gap-16">
            {a.steps && (
              <Part id="steps" title="Steps">
                <ol className="border-t-2 border-[#090909]">
                  {a.steps.map((s, i) => (
                    <li key={s.heading} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-4 border-b border-[#090909]/25 py-5">
                      <span className="flex size-9 items-center justify-center bg-[#090909] font-mono text-sm text-[#eceae3]">{i + 1}</span>
                      <div className="min-w-0">
                        <h3 className="text-lg font-medium leading-7">{s.heading}</h3>
                        <p className={`mt-1 text-[#090909]/80 ${BODY}`}>{s.body}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </Part>
            )}
            {a.code && (
              <Part id="code" title="Code">
                <div className="grid gap-8">
                  {a.code.map((c) => (
                    <figure key={c.label} className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[6px_6px_0_0_#090909]">
                      <figcaption className={`border-b-2 border-[#eceae3]/15 px-4 py-3 ${LABEL} text-[#eceae3]/70`}>{c.label}</figcaption>
                      <pre className="overflow-x-auto p-5 font-mono text-[13px] leading-6"><code>{c.text}</code></pre>
                    </figure>
                  ))}
                </div>
              </Part>
            )}
            {a.table && (
              <Part id="table" title="Table">
                <div className="overflow-x-auto border-2 border-[#090909] bg-[#f3f1ea] shadow-[6px_6px_0_0_#090909]">
                  <table className="w-full min-w-[34rem] text-left text-[15px]">
                    <caption className={`border-b-2 border-[#090909] px-4 py-3 text-left ${LABEL}`}>{a.table.caption}</caption>
                    <thead>
                      <tr className="bg-[#090909] text-[#eceae3]">
                        {a.table.columns.map((c) => <th key={c} scope="col" className={`px-4 py-3 ${LABEL}`}>{c}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {a.table.rows.map((r) => (
                        <tr key={r[0]} className="border-b border-[#090909]/20 align-top last:border-b-0">
                          {r.map((c, i) => (i === 0 ? <th key={c} scope="row" className="px-4 py-3 font-medium">{c}</th> : <td key={c} className="px-4 py-3 leading-6 text-[#090909]/80">{c}</td>))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Part>
            )}
            <Part id="points" title="Why">
              <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
                {a.points.map((p) => (
                  <div key={p.heading} className="border-t-2 border-[#090909] pt-4">
                    <dt className="text-lg font-medium leading-7">{p.heading}</dt>
                    <dd className="mt-2 text-[15px] leading-7 text-[#090909]/80">{p.body}</dd>
                  </div>
                ))}
              </dl>
            </Part>
            {a.related.length > 0 && (
              <div>
                <p className={`${LABEL} text-[#090909]/60`}>Keep reading</p>
                <ul className="mt-3 flex flex-wrap gap-3">
                  {a.related.map((r) => (
                    <li key={r.href}>
                      <Link href={r.href} className="inline-flex min-h-11 items-center border-2 border-[#090909] px-4 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors hover:bg-[#090909] hover:text-[#eceae3]">{r.label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </section>
    </PaperGround>
  );
}

/** Where next: three more questions as tiles on the dark ground, and the answer's docs page as the one yellow tile. */
export function MoreAnswers({ a }: { a: Answer }) {
  const more = moreAnswers(answers, a.slug);
  return (
    <>
      <SeamBand from={GRID} to={{ backgroundColor: "#090909" }} kind="stairs" seed={4} />
      <section className="relative isolate bg-[#090909] px-5 pb-20 pt-8 text-[#eceae3] md:px-10 md:pb-28 md:pt-10" aria-labelledby="more-a">
        <DarkField edges="bottom" />
        <div className={`${WRAP} relative`}>
          <h2 id="more-a" className={H2}>Go deeper<Stop /></h2>
          <ul className="mt-10 grid gap-5 md:mt-12 md:grid-cols-2 lg:grid-cols-4">
            {more.map((m) => (
              <li key={m.slug}>
                <Link href={`/answers/${m.slug}`} className="group flex h-full min-h-36 flex-col md:min-h-52 justify-between gap-6 border-2 border-[#eceae3] p-6 transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909] focus-visible:outline-none">
                  <span className={`${LABEL} opacity-60`}>Answer · {answerFormats(m).join(" · ")}</span>
                  <span className="flex items-end justify-between gap-4">
                    <span className="text-lg leading-7">{m.question}</span>
                    <ArrowRight className="size-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
            <li>
              <Link href={a.link.href} className="group flex h-full min-h-36 flex-col md:min-h-52 justify-between gap-6 border-2 border-[#f4d44d] bg-[#f4d44d] p-6 text-[#090909] shadow-[6px_6px_0_0_#eceae3] transition-[transform,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[9px_9px_0_0_#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">
                <span className={`${LABEL} opacity-70`}>The full story</span>
                <span className="flex items-end justify-between gap-4">
                  <span className="text-lg font-medium leading-7">{a.link.label}</span>
                  <ArrowRight className="size-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </Link>
            </li>
          </ul>
          <Link href="/answers" className={`mt-10 inline-flex min-h-11 items-center gap-2 ${LABEL} text-[#eceae3]/70 hover:text-[#eceae3]`}>
            <ArrowLeft className="size-3.5" aria-hidden="true" /> All {answers.length} questions
          </Link>
        </div>
      </section>
    </>
  );
}
