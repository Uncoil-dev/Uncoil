import { ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { HeaderAction } from "@/components/marketing/company/blocks";
import { CopyButton } from "@/components/marketing/company/copy-button";
import { FitCheck } from "@/components/marketing/company/fit-check";
import { MailboxScene } from "@/components/marketing/company/scenes";
import { BODY, H2, H3, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { LeadForm } from "@/components/marketing/lead-form";
import { PageHeader } from "@/components/marketing/page-header";
import { BRING, FIT_CALL_BODY, FIT_CALL_HREF, FIT_CALL_SUBJECT, ROUTES } from "./contact-data";

function Eyebrow({ children, tone }: { children: string; tone: "ink" | "cream" }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className={`size-2 ${tone === "ink" ? "bg-[#f4d44d]" : "bg-[#090909]"}`} aria-hidden="true" />
      {children}
    </p>
  );
}

/** Which inbox owns the question: three address cards, the free call lit yellow. */
function Doors() {
  return (
    <section className={`bg-[#090909] py-8 text-[#eceae3] md:py-10 ${SECTION}`} aria-labelledby="contact-doors">
      <div className={WRAP}>
        <Eyebrow tone="ink">Three ways in</Eyebrow>
        <h2 id="contact-doors" className={`mt-8 max-w-4xl ${H2}`}>Pick the inbox that owns the answer.</h2>
        <p className={`mt-6 max-w-xl text-[#eceae3]/70 ${BODY}`}>No form maze. Each button opens a plain email with the right subject already filled in.</p>
        <ul className="mt-12 grid gap-8 lg:grid-cols-[1.35fr_1fr_1fr]">
          {ROUTES.map((r, i) => (
            <li key={r.title} className="flex">
              <a
                href={r.href}
                className={`group flex w-full flex-col justify-between gap-10 border-2 border-[#eceae3] p-6 transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] md:p-8 ${r.featured ? "shadow-[8px_8px_0_0_#f4d44d]" : "shadow-[8px_8px_0_0_rgba(236,234,227,0.3)]"}`}
              >
                <div>
                  <p className={`flex items-center justify-between ${LABEL}`}>
                    <span>0{i + 1}</span>
                    {r.featured && <span className="bg-[#f4d44d] px-2 py-1 text-[#090909]">Free, 20 min</span>}
                  </p>
                  <h3 className={`mt-6 ${H3}`}>{r.title}</h3>
                  <p className="mt-4 text-[15px] leading-7 text-current/70">{r.body}</p>
                </div>
                <div>
                  <dl className="border-t-2 border-current/25 pt-4 font-mono text-[12px] leading-6">
                    <div className="flex gap-3"><dt className="w-16 shrink-0 text-current/50">To</dt><dd className="min-w-0 break-words">{r.to}</dd></div>
                    <div className="flex gap-3"><dt className="w-16 shrink-0 text-current/50">Subject</dt><dd className="min-w-0 break-words">{r.subject}</dd></div>
                  </dl>
                  <span className={`mt-6 flex items-center gap-2 ${LABEL}`}>
                    {r.action}
                    <ArrowUpRight className="size-4" aria-hidden="true" />
                  </span>
                </div>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Is it worth the call: four checks and a verdict. */
function Fit() {
  return (
    <section className={`bg-[#eceae3] py-8 text-[#090909] md:py-10 ${SECTION}`} aria-labelledby="contact-fit">
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:items-center`}>
        <div>
          <Eyebrow tone="cream">Ten-second check</Eyebrow>
          <h2 id="contact-fit" className={`mt-8 ${H2}`}>Is this a fit?</h2>
          <p className={`mt-6 max-w-md text-[#090909]/70 ${BODY}`}>Tick what is true. Nothing is sent anywhere. It only tells you whether the call is worth your twenty minutes.</p>
        </div>
        <FitCheck href={FIT_CALL_HREF} />
      </div>
    </section>
  );
}

/** What to have ready: the email the button opens, shown as an email, beside the four things it asks for. */
function Bring() {
  return (
    <section className={`bg-[#090909] py-8 text-[#eceae3] md:py-10 ${SECTION}`} aria-labelledby="contact-bring">
      <div className={WRAP}>
        <Eyebrow tone="ink">Before the call</Eyebrow>
        <h2 id="contact-bring" className={`mt-8 max-w-4xl ${H2}`}>Four things make the call count.</h2>
        <p className={`mt-6 max-w-xl text-[#eceae3]/70 ${BODY}`}>Short answers are fine. Skip anything you cannot share; sanitized staging data is always enough.</p>
        <div className="mt-12 grid gap-12 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
          <figure className="min-w-0 border-2 border-[#eceae3] shadow-[8px_8px_0_0_#f4d44d]">
            <figcaption className="flex items-center justify-between gap-4 border-b-2 border-[#eceae3] px-4 py-3">
              <span className={`${LABEL} text-[#eceae3]/60`}>The email your button opens</span>
              <CopyButton text={FIT_CALL_BODY} label="Copy template" className="min-h-11 px-2 text-[#f4d44d] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-[#f4d44d]" />
            </figcaption>
            <dl className="border-b-2 border-[#eceae3]/25 px-4 py-3 font-mono text-[12px] leading-6">
              <div className="flex gap-3"><dt className="w-16 shrink-0 text-[#eceae3]/50">To</dt><dd>hello@uncoil.dev</dd></div>
              <div className="flex gap-3"><dt className="w-16 shrink-0 text-[#eceae3]/50">Subject</dt><dd className="min-w-0 break-words">{FIT_CALL_SUBJECT}</dd></div>
            </dl>
            <pre className="overflow-x-auto whitespace-pre-wrap break-words p-4 font-mono text-[12px] leading-6 text-[#eceae3]/85 md:p-6 md:text-[13px]">{FIT_CALL_BODY}</pre>
          </figure>
          <ol className="border-l-2 border-t-2 border-[#eceae3]">
            {BRING.map(([title, body], i) => (
              <li key={title} className="grid grid-cols-[3.5rem_1fr] gap-4 border-b-2 border-r-2 border-[#eceae3] p-5 transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909]">
                <span className="font-pixel text-4xl leading-none tracking-[-0.05em] text-[#f4d44d]">0{i + 1}</span>
                <div>
                  <h3 className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{title}</h3>
                  <p className="mt-2 text-[15px] leading-6 text-current/70">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/** Rather write it down: the lead form. */
function Write() {
  return (
    <section className={`bg-[#eceae3] py-8 text-[#090909] md:py-10 ${SECTION}`} aria-labelledby="contact-write">
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[0.8fr_1.2fr]`}>
        <div>
          <Eyebrow tone="cream">Rather write it down?</Eyebrow>
          <h2 id="contact-write" className={`mt-8 ${H2}`}>Leave a note.</h2>
          <p className={`mt-6 max-w-md text-[#090909]/70 ${BODY}`}>Tell us enough to route it to the right person. We usually reply within one business day.</p>
        </div>
        <LeadForm />
      </div>
    </section>
  );
}

/** The /contact page: who to write to, whether it is a fit, what to bring, and a form for the rest. */
export function ContactPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <PageHeader
        eyebrow="One failure / one decision / five business days"
        title="Bring the messy agent."
        lede="Start with a free 20-minute fit call. We qualify one real failure and the sanitized evidence needed to investigate it, without turning the call into a free diagnosis."
        image="/images/company/contact-signal.png"
        scene={<MailboxScene />}
      >
        <HeaderAction href={FIT_CALL_HREF}>Book a fit call</HeaderAction>
        <HeaderAction href={appHref("/demo/project")} kind="secondary">Inspect the demo first</HeaderAction>
      </PageHeader>
      <Doors />
      <Fit />
      <Bring />
      <Write />
    </div>
  );
}
