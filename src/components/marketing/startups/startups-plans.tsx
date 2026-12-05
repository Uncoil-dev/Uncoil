import { H2, LABEL } from "@/components/marketing/home/ui";
import { plans } from "@/lib/pricing-plans";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

/** What the discounted plans actually include, read straight from the plan data. */
export function StartupsPlans() {
  return (
    <section className="border-t-2 border-[#eceae3] bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="plans">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#f4d44d]" aria-hidden="true" />What you get</p>
        <h2 id="plans" className={`mt-6 max-w-4xl ${H2}`}>The full plan. Not a cut-down one.</h2>
        <p className="mt-6 max-w-xl text-base leading-7 text-[#eceae3]/75 md:text-lg md:leading-8">A discount changes the price, not the plan. Free stays free for everyone.</p>
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {plans.map((p) => (
            <article key={p.id} className="group border-2 border-[#eceae3] p-6 shadow-[8px_8px_0_0_#eceae3] transition-colors hover:bg-[#eceae3] hover:text-[#090909] md:p-8">
              <p className={`opacity-60 ${LABEL}`}>{p.name}</p>
              <p className="mt-4 font-pixel text-6xl leading-none tracking-[-0.07em] md:text-7xl">{p.spans}</p>
              <p className={`mt-2 opacity-60 ${LABEL}`}>spans a month</p>
              <dl className="mt-6 grid grid-cols-3 gap-2 border-t-2 border-current pt-4">
                {([["Kept", p.retention], ["Members", p.members], ["Projects", p.projects]] as const).map(([k, v]) => (
                  <div key={k}>
                    <dd className="font-mono text-sm">{v}</dd>
                    <dt className={`mt-1 opacity-60 ${LABEL}`}>{k}</dt>
                  </div>
                ))}
              </dl>
              <ul className="mt-6 space-y-2 text-[15px] leading-6">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-3"><span className="mt-2 size-2 shrink-0 bg-current" aria-hidden="true" />{f}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
