import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import { Mark, NS_BODY, NS_H2, NsSection } from "./kit";

const pro = plans.find((p) => p.id === "pro")!;

const OURS = [
  `Tracing, ${pro.spans} spans a month`,
  "Error groups on every failed step",
  "Ask AI for the cause and a fix",
  "Spend Guard: cost cap, loop stop, kill switch",
  "Alerts by email and Slack",
];

/** What the same job costs in the tools we signed up for (their own in-app plan pages, December 2026). */
const ELSEWHERE = [
  { what: "Grouping failures into issues", how: "paid tier, from $30 a month" },
  { what: "Proposed root-cause fixes", how: "paid tier, or billed by trace volume" },
  { what: "Fix opened as a pull request", how: "enterprise plan, or ~$106-161 a month in usage on top of $39 a seat" },
];

/** Trial section: the price of finding the cause, set next to what that job costs elsewhere. */
export function PriceSection() {
  return (
    <NsSection id="ns-price" kicker="The price of the answer">
      <div className="mt-6 max-w-[46rem]">
        <h2 id="ns-price-title" className={NS_H2}>
          Finding the cause <Mark>shouldn&apos;t be an add-on.</Mark>
        </h2>
        <p className={`mt-6 ${NS_BODY}`}>
          Every tool in this space now promises to group your failures and suggest a fix. Most put it behind a higher plan
          or bill it by volume. In Uncoil it is part of the ${pro.monthly} plan, at one flat price.
        </p>
      </div>
      <div className="mt-12 grid gap-px bg-[#eceae3]/20 md:grid-cols-2">
        <div className="bg-[#eceae3] p-6 text-[#090909] md:p-8">
          <p className="font-sans text-sm font-semibold">Uncoil {pro.name}</p>
          <p className="mt-2 font-sans text-6xl font-semibold tracking-[-0.04em] tabular-nums">
            ${pro.monthly}<span className="ml-2 text-lg font-medium tracking-normal text-[#090909]/60">/ month, flat</span>
          </p>
          <ul className="mt-6 space-y-3 font-sans text-base">
            {OURS.map((line) => (
              <li key={line} className="flex gap-3">
                <Check className="mt-1 size-4 shrink-0" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
          <p className="mt-6 font-sans text-sm text-[#090909]/70">No seats to count, no usage meter on the answers. Free plan to start, no card.</p>
        </div>
        <div className="bg-[#090909] p-6 md:p-8">
          <p className="font-sans text-sm font-semibold text-[#eceae3]/70">The same job elsewhere</p>
          <dl className="mt-6 divide-y divide-[#eceae3]/15 border-y border-[#eceae3]/15">
            {ELSEWHERE.map((row) => (
              <div key={row.what} className="py-4">
                <dt className="font-sans text-base font-semibold">{row.what}</dt>
                <dd className="mt-1 font-sans text-[15px] leading-6 text-[#eceae3]/75">{row.how}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 font-mono text-[11px] leading-5 text-[#eceae3]/55">
            From the plan pages inside four popular tracing tools, checked December 2026. Prices change; check before you buy.
          </p>
        </div>
      </div>
      <div className="mt-10 flex flex-wrap items-center gap-6">
        <Link href={appHref("/sign-up")} className="inline-flex min-h-12 items-center gap-3 bg-[#f4d44d] px-6 font-sans text-base font-semibold text-[#090909] hover:bg-[#fff4b5] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">
          Start free <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
        <Link href="/pricing" className="inline-flex min-h-11 items-center gap-2 font-sans text-base font-medium underline underline-offset-4 hover:text-[#f4d44d]">
          Compare every plan
        </Link>
      </div>
    </NsSection>
  );
}
