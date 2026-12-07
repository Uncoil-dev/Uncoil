import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import { BODY, H2, LABEL, primary } from "../ui";
import { Fig, Go, Ground, boxClass } from "./base";

const pro = plans.find((p) => p.id === "pro")!;

const OURS = [
  `Tracing, ${pro.spans} spans a month`,
  "Error groups on every failed step",
  "Ask AI for the cause and a fix",
  "Spend Guard: cost cap, loop stop, kill switch",
  "Alerts by email and Slack",
];

/** What the same jobs cost in the tools we signed up for (their own plan pages, December 2026). */
const ELSEWHERE = [
  ["Group failures into issues", "A paid tier, from $30 a month"],
  ["Propose a root-cause fix", "A paid tier, or billed by trace volume"],
  ["Open the fix as a pull request", "Enterprise, or about $106 to $161 a month of usage on top of $39 a seat"],
] as const;

/** The price of the answer: finding the cause on one flat plan, next to what the same job costs elsewhere (competitors unnamed). */
export function PriceSection({ n = "07" }: { n?: string }) {
  return (
    <Ground id="price-answer" on="ink" n={n} label="The price of the answer">
      <h2 id="price-answer-title" className={`max-w-[14ch] ${H2}`}>The answer is not an add-on.</h2>
      <p className={`mt-6 max-w-[36rem] ${BODY}`}>Every tool here now promises to group your failures and suggest a fix. Most put it behind a higher plan or bill it by volume. In Uncoil it is the ${pro.monthly} plan.</p>
      <div className="mt-12 grid gap-8 lg:grid-cols-2">
        <div className={`bg-[#eceae3] p-5 text-[#090909] md:p-7 ${boxClass("ink", true)}`}>
          <p className={LABEL}>Uncoil {pro.name}</p>
          <p className="mt-3 font-pixel text-7xl leading-none tracking-[-0.07em] md:text-8xl">${pro.monthly}<span className="ml-2 text-2xl tracking-[-0.04em] md:text-3xl">a month, flat</span></p>
          <ul className="mt-6 space-y-2 border-t-2 border-[#090909] pt-5 text-[15px] leading-6">
            {OURS.map((o) => <li key={o} className="flex gap-3"><span className="mt-2 size-2 shrink-0 bg-[#090909]" aria-hidden="true" />{o}</li>)}
          </ul>
          <a href={appHref("/sign-up")} className={`${primary("cream")} mt-7 min-h-12`}>Start free</a>
        </div>
        <div className={`self-start bg-[#090909] ${boxClass("ink")}`}>
          <p className={`border-b-2 border-[#eceae3] px-5 py-3 ${LABEL}`}>The same job elsewhere</p>
          <ul className="divide-y-2 divide-[#eceae3]">
            {ELSEWHERE.map(([job, cost]) => (
              <li key={job} className="px-5 py-5">
                <p className="text-lg font-semibold leading-6">{job}</p>
                <p className="mt-2 font-mono text-[13px] leading-5 text-[#eceae3]/80">{cost}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <Fig n={6} on="ink" note="Public prices">Plan pages checked December 2026</Fig>
      <Go href="/pricing" on="ink">Compare every plan</Go>
    </Ground>
  );
}
