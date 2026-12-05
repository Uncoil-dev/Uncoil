import Link from "next/link";
import type { Answer } from "@/lib/answers";
import { answers } from "@/lib/answers";
import { AFTER_HEADLINE, BODY, H3, LABEL, SECTION, WRAP, primary } from "@/components/marketing/home/ui";
import { moreAnswers } from "./answer-data";

const box = "border-2 border-[#eceae3] shadow-[6px_6px_0_0_#f4d44d]";

function Heading({ children, id }: { children: string; id: string }) {
  return (
    <h2 id={id} className={`flex items-center gap-3 ${LABEL} text-[#f4d44d]`}>
      <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
      {children}
    </h2>
  );
}

/** The question and its short answer: the question on black, the answer on yellow. */
export function AnswerTop({ a }: { a: Answer }) {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION} pt-14 md:pt-20`}>
      <div className={WRAP}>
        <Link href="/answers" className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#f4d44d] hover:underline">← All answers</Link>
        <div className="mt-8 grid border-2 border-[#eceae3] lg:grid-cols-[1.1fr_1fr]">
          <div className="p-8 md:p-12">
            <p className={`${LABEL} opacity-60`}>Question</p>
            <h1 className="mt-5 font-pixel text-[clamp(1.9rem,4.2vw,3.6rem)] leading-[0.98] tracking-[-0.05em]">{a.question}</h1>
          </div>
          <div className="bg-[#f4d44d] p-8 text-[#090909] md:p-12">
            <p className={`${LABEL} opacity-70`}>Short answer</p>
            <p className={`mt-5 ${BODY}`}>{a.answer}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Steps, code, table and points on the dark ground, with a labelled rail of what is on the page. */
export function AnswerDetail({ a }: { a: Answer }) {
  const rail = [a.steps && ["steps", "Steps"], a.code && ["code", "Code"], a.table && ["table", "Table"], ["points", "Why"]].filter(Boolean) as [string, string][];
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[180px_minmax(0,1fr)] lg:gap-14`}>
        <nav aria-label="On this page" className="lg:sticky lg:top-24 lg:self-start">
          <p className={`${LABEL} opacity-60`}>On this page</p>
          <ul className="mt-4 flex flex-wrap gap-2 lg:grid">
            {rail.map(([id, name]) => (
              <li key={id}><a href={`#${id}`} className="inline-block border-2 border-[#eceae3] px-3 py-2 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] lg:block">{name}</a></li>
            ))}
          </ul>
        </nav>
        <div className="grid min-w-0 max-w-3xl gap-14">
          {a.steps && (
            <div className="min-w-0">
              <Heading id="steps">Steps</Heading>
              <ol className="mt-6 grid gap-4">
                {a.steps.map((s, i) => (
                  <li key={s.heading} className={`flex gap-4 p-5 ${box}`}>
                    <span className="flex size-9 shrink-0 items-center justify-center bg-[#f4d44d] font-mono text-sm text-[#090909]">{i + 1}</span>
                    <div className="min-w-0">
                      <h3 className="font-mono text-xs uppercase tracking-[0.12em]">{s.heading}</h3>
                      <p className="mt-2 text-[15px] leading-7 opacity-80">{s.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {a.code && (
            <div className="min-w-0">
              <Heading id="code">Code</Heading>
              <div className="mt-6 grid gap-6">
                {a.code.map((c) => (
                  <figure key={c.label} className="border-2 border-[#eceae3]">
                    <figcaption className="border-b-2 border-[#eceae3] bg-[#eceae3] px-4 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]">{c.label}</figcaption>
                    <pre className="overflow-x-auto p-4 font-mono text-xs leading-6"><code>{c.text}</code></pre>
                  </figure>
                ))}
              </div>
            </div>
          )}
          {a.table && (
            <div className="min-w-0">
              <Heading id="table">Table</Heading>
              <div className="mt-6 overflow-x-auto bg-[#eceae3] text-[#090909] shadow-[6px_6px_0_0_#f4d44d]">
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <caption className="bg-[#090909] px-4 py-3 text-left font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3] outline outline-2 outline-[#eceae3]">{a.table.caption}</caption>
                  <thead><tr className="border-b-2 border-[#090909] bg-[#f4d44d]">{a.table.columns.map((c) => <th key={c} scope="col" className="px-4 py-3 font-mono text-[10px] uppercase tracking-[0.14em]">{c}</th>)}</tr></thead>
                  <tbody>{a.table.rows.map((r) => <tr key={r[0]} className="border-b border-[#090909]/20 align-top">{r.map((c, i) => i === 0 ? <th key={c} scope="row" className="px-4 py-3 font-medium">{c}</th> : <td key={c} className="px-4 py-3 leading-6 opacity-80">{c}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </div>
          )}
          <div>
            <Heading id="points">Why</Heading>
            <ul className="mt-6 grid gap-4">
              {a.points.map((p) => (
                <li key={p.heading} className="border-l-4 border-[#f4d44d] pl-5">
                  <h3 className="font-mono text-xs uppercase tracking-[0.12em]">{p.heading}</h3>
                  <p className="mt-2 text-[15px] leading-7 opacity-80">{p.body}</p>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <Link href={a.link.href} className={primary("ink")}>{a.link.label}</Link>
            <ul className="flex flex-wrap gap-3" aria-label="Keep reading">
              {a.related.map((r) => <li key={r.href}><Link href={r.href} className="inline-block border-2 border-[#eceae3] px-3 py-2 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors hover:bg-[#eceae3] hover:text-[#090909]">{r.label}</Link></li>)}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Three more questions, so a visitor who has what they need can still keep going. */
export function MoreAnswers({ slug }: { slug: string }) {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="more-a">
      <div className={WRAP}>
        <h2 id="more-a" className={H3}>More questions</h2>
        <ul className={`grid gap-5 md:grid-cols-3 ${AFTER_HEADLINE}`}>
          {moreAnswers(answers, slug).map((m) => (
            <li key={m.slug}>
              <Link href={`/answers/${m.slug}`} className="block h-full border-2 border-[#090909] p-5 shadow-[6px_6px_0_0_#090909] transition-colors hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
                <p className="text-base leading-7">{m.question}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
