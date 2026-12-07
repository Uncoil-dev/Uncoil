import { ArrowRight } from "lucide-react";
import { H2, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { APPLY_FIELDS, APPLY_HREF, APPLY_SUBJECT, STEPS } from "./startups-data";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

/** How to get a code: three steps beside the email that applying opens. */
export function StartupsSteps() {
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="steps">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#f4d44d]" aria-hidden="true" />How to apply</p>
        <h2 id="steps" className={`mt-6 max-w-4xl ${H2}`}>One email. A code in two days.</h2>
        <div className="mt-12 grid gap-10 lg:grid-cols-2 lg:gap-14">
          <ol className="space-y-8">
            {STEPS.map(([title, body], n) => (
              <li key={title} className="grid grid-cols-[3.5rem_1fr] gap-4">
                <span className="font-pixel text-5xl leading-none tracking-[-0.06em] text-[#f4d44d]">{n + 1}</span>
                <div>
                  <h3 className={LABEL}>{title}</h3>
                  <p className="mt-2 text-base leading-7 text-[#eceae3]/75">{body}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="border-2 border-[#eceae3] shadow-[10px_10px_0_0_#eceae3]" aria-label="The email you send">
            <p className={`flex flex-wrap gap-x-4 border-b-2 border-[#eceae3] px-5 py-3 ${LABEL}`}><span className="opacity-60">To</span>hello@uncoil.dev<span className="opacity-60">Subject</span>{APPLY_SUBJECT}</p>
            <ul className="space-y-4 p-5 font-mono text-[13px] leading-6 md:p-6">
              {APPLY_FIELDS.map((f) => (
                <li key={f}>
                  <span className="opacity-80">{f}</span>
                  <span className="mt-2 block h-px bg-[#eceae3]/30" aria-hidden="true" />
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-12 flex flex-wrap gap-4">
          <a href={APPLY_HREF} className={primary("ink")}>Apply by email <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></a>
          <a href="/pricing" className={secondary("ink")}>See plans</a>
        </div>
      </div>
    </section>
  );
}
