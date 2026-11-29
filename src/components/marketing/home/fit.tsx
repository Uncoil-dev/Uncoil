import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "./eyebrow";
import { FitScenes } from "./fit-scenes";
import { FIT_COLUMNS, FIT_ROWS, NOT_FOR_YOU } from "./fit-rows";
import { AFTER_EYEBROW, BODY, H2, H3, LABEL, SECTION, WRAP } from "./ui";

const UNCOIL = 1;

/**
 * Is this for me: three kinds of tool side by side, with Uncoil as the dark column that stands
 * a little taller than the rest, then the honest list of who should look elsewhere. Categories
 * only; no product is named.
 */
export function Fit() {
  return (
    <section id="fit" className={`scroll-mt-16 bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="mix-fit-title">
      <div className={WRAP}>
        <Eyebrow n="08" on="cream">Is this for you</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] lg:items-end lg:gap-14`}>
          <h2 id="mix-fit-title" className={`max-w-[14ch] ${H2}`}>Is this for me?</h2>
          <p className={`max-w-md text-black/75 ${BODY}`}>Three ways to see what your agent did, side by side. Pick the one that fits the size of the problem.</p>
        </div>

        <FitScenes />

        {/* Wide screens: one real table. The Uncoil column is dark and rises above the header line. */}
        <table className="hidden w-full table-fixed border-separate border-spacing-0 text-left lg:table">
          <caption className="sr-only">Plain logs, Uncoil and a full observability suite compared</caption>
          <thead>
            <tr>
              <td className="w-[17%]" />
              {FIT_COLUMNS.map((c, i) => (
                <th key={c} scope="col" className={`px-5 pb-4 pt-5 align-bottom font-pixel text-[clamp(1.5rem,2.2vw,2.1rem)] font-normal leading-[0.95] tracking-[-0.05em] ${i === UNCOIL ? "border-t-4 border-[#f4d44d] bg-[#090909] text-[#eceae3]" : "border-t-2 border-[#090909]"}`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FIT_ROWS.map((row, r) => (
              <tr key={row.label}>
                <th scope="row" className="border-t border-black/25 py-5 pr-4 align-top font-mono text-[11px] font-normal uppercase tracking-[0.14em]">
                  <span className="mr-2 text-black/45">{String(r + 1).padStart(2, "0")}</span>
                  {row.label}
                </th>
                {row.cells.map((cell, i) => (
                  <td key={i} className={`px-5 py-5 align-top text-[15px] leading-6 ${i === UNCOIL ? `bg-[#090909] text-[#eceae3] ${r > 0 ? "border-t border-[#eceae3]/20" : ""}` : "border-t border-black/25 text-black/75"} ${i === UNCOIL && r === FIT_ROWS.length - 1 ? "pb-7" : ""}`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        {/* Narrow screens: one block per question, the three answers under it. */}
        <div className="lg:hidden">
          {FIT_ROWS.map((row, r) => (
            <section key={row.label} className="border-t-2 border-[#090909] py-5" aria-label={row.label}>
              <h3 className={`flex items-baseline gap-3 ${LABEL}`}>
                <span className="text-black/45">{String(r + 1).padStart(2, "0")}</span>
                {row.label}
              </h3>
              <dl className="mt-4 grid gap-3">
                {row.cells.map((cell, i) => (
                  <div key={i} className={`px-4 py-3 ${i === UNCOIL ? "bg-[#090909] text-[#eceae3] shadow-[inset_4px_0_0_#f4d44d]" : "border border-black/20"}`}>
                    <dt className={`${i === UNCOIL ? "text-[#f4d44d]" : "text-black/55"} ${LABEL}`}>{FIT_COLUMNS[i]}</dt>
                    <dd className="mt-1 text-[15px] leading-6">{cell}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <p className={`mt-6 text-black/55 ${LABEL}`}>The first and last columns describe each kind of tool in general, not one product.</p>

        <div className="mt-12 grid gap-6 border-t-2 border-[#090909] pt-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-14 lg:pt-10">
          <h3 className={`max-w-[10ch] ${H3}`}>Not for you if</h3>
          <div>
            <ul className="border-t border-black/25">
              {NOT_FOR_YOU.map((line) => (
                <li key={line} className="flex items-start gap-4 border-b border-black/25 py-4 text-base leading-7 md:text-lg md:leading-8">
                  <span aria-hidden="true" className="mt-[0.6rem] size-3 shrink-0 border-2 border-[#090909] md:mt-[0.7rem]" />
                  {line}
                </li>
              ))}
            </ul>
            <Link href="/how-we-work" className={`mt-3 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>
              How we work with customers <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
