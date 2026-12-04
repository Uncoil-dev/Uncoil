import Link from "next/link";
import { comparisons } from "@/lib/seo-pages";
import { Reveal } from "@/components/marketing/landing/reveal";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, H2, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { criteria, trialSteps } from "./best-tools-data";

const BOX = "border-2 border-[#eceae3] shadow-[6px_6px_0_0_#eceae3]/30";

function Label({ children }: { children: string }) {
  return (
    <p className={`flex items-center gap-3 text-[#eceae3]/60 ${LABEL}`}>
      <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
      {children}
    </p>
  );
}

/** Five buyer questions; each box says what to look for and how Uncoil answers it. */
export function Questions() {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <Label>How to choose</Label>
        <h2 className={`${H2} ${AFTER_EYEBROW} max-w-4xl`}>Five questions that decide it.</h2>
        <ol className={`${AFTER_HEADLINE} grid gap-5 md:grid-cols-2`}>
          {criteria.map((c, i) => (
            <Reveal key={c.q} delay={i * 0.05} className={i === 4 ? "md:col-span-2" : ""}>
              <li className={`group h-full list-none border-2 border-[#eceae3] p-6 shadow-[6px_6px_0_0_#eceae3] transition-colors hover:bg-[#eceae3] hover:text-black md:p-8`}>
                <div className="flex items-start gap-5">
                  <span className="font-pixel text-5xl leading-none tracking-[-0.06em] text-[#f4d44d] group-hover:text-black">{i + 1}</span>
                  <div>
                    <h3 className="font-pixel text-2xl leading-tight tracking-[-0.05em] md:text-3xl">{c.q}</h3>
                    <p className="mt-3 text-[15px] leading-6 opacity-75">{c.look}</p>
                  </div>
                </div>
                <p className="mt-6 border-t-2 border-current/30 pt-4 text-[15px] leading-6">
                  <span className={`mr-3 ${LABEL} opacity-60`}>Uncoil</span>{c.uncoil}
                </p>
              </li>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** One table of every tool compared on the site: who it suits and where its comparison lives. */
export function Options() {
  return (
    <section className={`border-t-2 border-[#eceae3]/20 bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <Label>The options</Label>
        <h2 className={`${H2} ${AFTER_EYEBROW} max-w-4xl`}>Who each one fits.</h2>
        <p className={`mt-6 max-w-2xl text-[#eceae3]/65 ${BODY}`}>We make Uncoil, so read this with that in mind. Descriptions of other tools are short summaries; check their sites for current features and pricing.</p>
        <div className={`${AFTER_HEADLINE} ${BOX}`}>
          <table className="block w-full border-collapse text-left md:table">
            <thead className="sr-only md:table-header-group md:not-sr-only">
              <tr className={`border-b-2 border-[#eceae3] text-[#eceae3]/60 ${LABEL}`}>
                <th scope="col" className="px-6 py-4">Tool</th>
                <th scope="col" className="px-6 py-4">Best when you</th>
                <th scope="col" className="px-6 py-4">Read</th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              <tr className="relative block border-b-2 border-[#f4d44d] bg-[#f4d44d] p-5 text-black md:table-row md:p-0">
                <th scope="row" className="block font-pixel text-2xl tracking-[-0.04em] md:table-cell md:px-6 md:py-6">Uncoil</th>
                <td className="block pt-2 leading-6 md:table-cell md:px-6 md:py-6">Run agents and want managed tracing, cost, alerts and evaluation, with an EU region.</td>
                <td className="block pt-3 md:table-cell md:px-6 md:py-6"><Link href="/product/trace-viewer" className="underline underline-offset-4">Trace viewer</Link></td>
              </tr>
              {comparisons.map((c) => (
                <tr key={c.slug} className="block border-b border-[#eceae3]/20 p-5 transition-colors last:border-b-0 hover:bg-[#eceae3] hover:text-black md:table-row md:p-0">
                  <th scope="row" className="block font-pixel text-2xl tracking-[-0.04em] md:table-cell md:px-6 md:py-5 md:align-top">{c.name}</th>
                  <td className="block pt-2 leading-6 opacity-80 md:table-cell md:px-6 md:py-5 md:align-top">{c.pickThem[0]}.</td>
                  <td className="block pt-3 md:table-cell md:px-6 md:py-5 md:align-top"><Link href={`/compare/${c.slug}`} className="underline underline-offset-4">Uncoil vs {c.name}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

/** A low-risk way to test a tool: run it beside the current one. */
export function Trial() {
  return (
    <section className={`border-t-2 border-[#eceae3]/20 bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <Label>Before you commit</Label>
        <h2 className={`${H2} ${AFTER_EYEBROW} max-w-4xl`}>Test it beside what you have.</h2>
        <p className={`mt-6 max-w-2xl text-[#eceae3]/65 ${BODY}`}>Reading a feature list only goes so far. Send the same traces to two tools for a week and judge them on your own runs.</p>
        <ol className={`${AFTER_HEADLINE} grid gap-5 md:grid-cols-3`}>
          {trialSteps.map((s, i) => (
            <Reveal key={s.n} delay={i * 0.08}>
              <li className="relative h-full list-none border-2 border-[#eceae3] p-6 shadow-[6px_6px_0_0_#eceae3] transition-colors hover:bg-[#eceae3] hover:text-black">
                <span className="inline-flex size-10 items-center justify-center bg-[#f4d44d] font-pixel text-xl text-black">{s.n}</span>
                <h3 className="mt-5 font-pixel text-2xl tracking-[-0.05em]">{s.title}</h3>
                <p className="mt-3 text-[15px] leading-6 opacity-75">{s.body}</p>
              </li>
            </Reveal>
          ))}
        </ol>
        <p className="mt-8"><Link href="/switch" className={`underline underline-offset-4 ${LABEL}`}>How switching works</Link></p>
      </div>
    </section>
  );
}
