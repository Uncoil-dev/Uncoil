import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { sections } from "@/lib/how-we-work";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, HERO, LABEL, WRAP, primary } from "@/components/marketing/home/ui";
import { FOCUS, Proof } from "./proof";

const [mail, status, privacy, terms] = sections.find((s) => s.title === "Support")?.items ?? [];

const INBOXES = [
  ["Questions", "hello@uncoil.dev"],
  ["Security reports", "security@uncoil.dev"],
  ["Account deletion", "privacy@uncoil.dev"],
] as const;

/** Who answers me: the closing on ink, three inboxes as one ruled ledger, then the way in. */
export function HowWeWorkClosing() {
  return (
    <section aria-labelledby="hww-support" className="relative isolate bg-[#090909] px-5 pb-20 pt-14 text-[#eceae3] md:px-10 md:pb-28 md:pt-20">
      <DarkField />
      <div className={`relative ${WRAP} grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16`}>
        <div>
          <h2 id="hww-support" className={HERO}>
            Write to a person<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#eceae3]">.</span>
          </h2>
          <p className={`mt-6 max-w-md text-[#eceae3]/75 ${BODY}`}>{mail.text}</p>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row">
            <Link href="/contact" className={`w-full sm:w-auto ${primary("ink")}`}>
              Open the contact form <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </div>
        </div>
        <div className="self-end">
          <ul className="border-t-2 border-[#eceae3]">
            {INBOXES.map(([what, address]) => (
              <li key={address}>
                <a href={`mailto:${address}`} className={`flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b-2 border-[#eceae3] px-1 py-6 transition-[background-color,color,padding] duration-200 hover:bg-[#eceae3] hover:px-4 hover:text-[#090909] ${FOCUS}`}>
                  <span className={LABEL}>{what}</span>
                  <span className="font-mono text-base md:text-xl">{address}</span>
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
            {[status, privacy, terms].map((s) => <Proof key={s.proof.label} proof={s.proof} />)}
          </p>
        </div>
      </div>
    </section>
  );
}
