import Link from "next/link";
import { plans } from "@/lib/pricing-plans";
import { sections } from "@/lib/how-we-work";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, H2, LABEL, WRAP } from "@/components/marketing/home/ui";
import { Proof } from "./proof";

const [, self, enterprise] = sections.find((s) => s.title === "Pricing")?.items ?? [];

/**
 * What will I pay: every plan as one cell of a dark strip that runs edge to edge, the price big,
 * the traces it keeps under it, Enterprise last, by email. Prices come from the pricing source.
 */
export function PriceStrip() {
  const cells = [
    ...plans.map((p) => ({ name: p.name, big: p.monthly === 0 ? "$0" : `$${p.monthly}`, unit: p.monthly === 0 ? "free, no card" : "a month", note: `Traces kept ${p.retention}`, href: "/pricing" })),
    { name: "Enterprise", big: "Email", unit: "we agree terms", note: "Retention you set", href: "/contact" },
  ];
  return (
    <section aria-labelledby="hww-price" className="relative isolate bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20">
      <DarkField />
      <div className={`relative ${WRAP}`}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] lg:items-end">
          <h2 id="hww-price" className={H2}>Prices are public. You buy them yourself.</h2>
          <p className={`max-w-md text-[#eceae3]/75 ${BODY}`}>{self.text} {enterprise.text}</p>
        </div>
        <ul className="mt-10 grid border-2 border-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] sm:grid-cols-2 md:mt-14 lg:grid-cols-4">
          {cells.map((c, i) => (
            <li key={c.name} className={`border-[#eceae3]/25 ${i ? "border-t sm:border-t-0" : ""} ${i % 2 ? "sm:border-l" : ""} ${i > 1 ? "sm:border-t lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""}`}>
              <Link href={c.href} className={`group block h-full bg-[#090909] px-6 py-8 transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909] md:px-8 md:py-10 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d]`}>
                <p className={`${LABEL} opacity-70`}>{c.name}</p>
                <p className="mt-5 font-pixel text-[clamp(2.8rem,4.6vw,4.5rem)] leading-[0.9] tracking-[-0.07em]">{c.big}</p>
                <p className="mt-2 font-mono text-xs opacity-70">{c.unit}</p>
                <p className="mt-6 border-t border-current/20 pt-4 text-[15px] leading-6 opacity-85">{c.note}</p>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-8 flex flex-wrap gap-x-6 gap-y-2">
          <Proof proof={self.proof} />
          <Proof proof={enterprise.proof} />
        </p>
      </div>
    </section>
  );
}
