import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { AFTER_EYEBROW, AFTER_HEADLINE, H2, LABEL, SECTION, WRAP } from "../ui";

// Every line is taken from the security page and its data-location table.
const FACTS = [
  { title: "Encrypted", line: "TLS 1.3 in transit, AES-256 at rest." },
  { title: "Keys shown once", line: "Only a hash of your project key is stored on our side." },
  { title: "Projects stay apart", line: "Traces are scoped to the project the key belongs to. There is no cross-project query." },
  { title: "Secrets redacted", line: "Email, phone, card, SSN and API-key patterns are redacted before queued events leave the EU." },
  { title: "In the EU, with one exception", line: "Accounts in Ireland, traces in Frankfurt. Queued events pass through Inngest in the United States." },
  { title: "Open code", line: "MIT licensed, on GitHub." },
] as const;

/** Where the data goes, stated as plainly as the security page states it. */
export function Trust() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="trust-title">
      <div className={WRAP}>
        <Eyebrow n="06" on="cream">Your data</Eyebrow>
        <h2 id="trust-title" className={`${AFTER_EYEBROW} max-w-[16ch] ${H2}`}>Plain answers about your data.</h2>
        <ul className={`${AFTER_HEADLINE} grid border-y-2 border-[#090909] md:grid-cols-2 lg:grid-cols-3`}>
          {FACTS.map((f, i) => (
            <li key={f.title} className="border-b border-black/25 py-6 md:px-6 md:[&:nth-child(2n+1)]:pl-0 lg:[&:nth-child(2n+1)]:pl-6 lg:[&:nth-child(3n+1)]:pl-0 lg:[&:nth-last-child(-n+3)]:border-b-0">
              <p className={`flex items-center gap-2 ${LABEL}`}><span aria-hidden="true" className="size-2 bg-[#f4d44d] outline outline-1 outline-[#090909]" />{String(i + 1).padStart(2, "0")}</p>
              <h3 className="mt-3 font-pixel text-[clamp(1.6rem,2.4vw,2.25rem)] leading-[0.95] tracking-[-0.05em]">{f.title}</h3>
              <p className="mt-3 text-base leading-7 text-black/75">{f.line}</p>
            </li>
          ))}
        </ul>
        <Link href="/security" className={`mt-8 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>Where every byte lives <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
    </section>
  );
}
