import Link from "next/link";
import type { Answer } from "@/lib/answers";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

const parts = [
  ["1", "The question as you would type it into a search box."],
  ["2", "The short answer, before anything else."],
  ["3", "The detail that backs it up: a table, steps or short points."],
  ["4", "The docs or product page to open next."],
] as const;

const badge = "flex size-7 shrink-0 items-center justify-center bg-[#090909] font-mono text-xs text-[#eceae3]";

/** One real answer laid out as a page, with its four parts numbered. */
export function SampleAnswer({ answer: a }: { answer: Answer }) {
  const cols = a.table?.columns ?? [];
  const rows = a.table?.rows.slice(0, 3) ?? [];
  return (
    <section className="border-t-2 border-[#eceae3]/25 bg-[#090909] px-5 pb-16 pt-14 text-[#eceae3] md:px-10 md:pb-24 md:pt-20" aria-labelledby="sample-title">
      <div className="mx-auto grid max-w-[1280px] grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
        <div>
          <p className={`${LABEL} text-[#eceae3]/60`}>How an answer reads</p>
          <h2 id="sample-title" className={`${H2} mt-6`}>Short answer first.</h2>
          <ol className="mt-8 space-y-4">
            {parts.map(([n, text]) => (
              <li key={n} className="flex items-start gap-4">
                <span className="flex size-7 shrink-0 items-center justify-center border-2 border-[#eceae3] font-mono text-xs">{n}</span>
                <span className={`${BODY} text-base opacity-80 md:text-base`}>{text}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="border-2 border-[#eceae3] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#f4d44d]" role="group" aria-label={`Example answer: ${a.title}`}>
          <p className="truncate border-b-2 border-[#090909] bg-[#090909] px-4 py-3 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]">uncoil.dev/answers/{a.slug}</p>
          <div className="space-y-5 p-5 md:p-7">
            <div className="flex items-start gap-3"><span className={badge}>1</span><p className="font-pixel text-xl leading-[1.05] tracking-[-0.03em] md:text-2xl">{a.question}</p></div>
            <div className="flex items-start gap-3 border-2 border-[#090909] bg-[#f4d44d] p-4"><span className={badge}>2</span><p className="text-sm leading-6 md:text-base md:leading-7">{a.answer}</p></div>
            {a.table && (
              <div className="flex items-start gap-3">
                <span className={badge}>3</span>
                <div className="min-w-0 flex-1 overflow-x-auto">
                  <table className="w-full min-w-[26rem] border-2 border-[#090909] text-left text-xs md:text-sm">
                    <caption className="sr-only">{a.table.caption}</caption>
                    <thead><tr className="border-b-2 border-[#090909] bg-[#090909] text-[#eceae3]">{cols.map((c) => <th key={c} scope="col" className="px-3 py-2 font-mono text-[10px] font-normal uppercase tracking-[0.12em]">{c}</th>)}</tr></thead>
                    <tbody>{rows.map((r) => <tr key={r[0]} className="border-b border-[#090909]/25 align-top">{r.map((c, i) => i === 0 ? <th key={c} scope="row" className="px-3 py-2 font-medium">{c}</th> : <td key={c} className="px-3 py-2 leading-5">{c}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              </div>
            )}
            <div className="flex items-center gap-3"><span className={badge}>4</span><Link href={`/answers/${a.slug}`} className="font-mono text-xs uppercase tracking-[0.14em] underline underline-offset-4">Read this answer</Link></div>
          </div>
        </div>
      </div>
    </section>
  );
}
