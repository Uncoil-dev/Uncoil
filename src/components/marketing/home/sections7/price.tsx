import { plans } from "@/lib/pricing-plans";
import { Fig, Frame, Mark, Section } from "./base";

const pro = plans.find((p) => p.id === "pro")!;

/** What the same jobs cost in the tools we signed up for (their own plan pages, December 2026). */
const ROWS = [
  ["Group failures into issues", "A paid tier, from $30 a month", "Included"],
  ["Propose a root-cause fix", "A paid tier, or billed by trace volume", "Included"],
  ["Open the fix as a pull request", "Enterprise, or about $106 to $161 a month of usage on top of $39 a seat", "A prompt for your agent, included"],
] as const;

/** The price of the answer: finding the cause on one flat plan, next to what the same job costs elsewhere (competitors unnamed). */
export function PriceSection() {
  return (
    <Section
      id="price-answer" on="ink" layout="stack"
      title={<>The answer is not an <Mark>add-on.</Mark></>}
      text={`Most tools put grouping, fixes and pull requests behind a higher plan or bill them by volume. In Uncoil the answer is part of the $${pro.monthly} plan, at one flat price.`}
      href="/pricing"
      link="Compare every plan"
    >
      <Frame title="The same job" meta={`Uncoil ${pro.name} · $${pro.monthly} flat`}>
        <table className="w-full border-collapse text-left font-sans text-[15px] leading-6">
          <thead>
            <tr className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70">
              <th scope="col" className="pb-3 pr-4 font-normal">Job</th>
              <th scope="col" className="pb-3 pr-4 font-normal">Elsewhere</th>
              <th scope="col" className="pb-3 font-normal">Uncoil</th>
            </tr>
          </thead>
          <tbody className="align-top">
            {ROWS.map(([job, other, ours]) => (
              <tr key={job} className="border-t border-[#eceae3]/25">
                <th scope="row" className="py-4 pr-4 font-semibold">{job}</th>
                <td className="py-4 pr-4 text-[#eceae3]/80">{other}</td>
                <td className="py-4 font-semibold">{ours}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Frame>
      <Fig note="Public prices">Plan pages checked December 2026</Fig>
    </Section>
  );
}
