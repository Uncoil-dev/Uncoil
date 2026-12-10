import { LINK_FACTS } from "@/components/marketing/referral-facts";
import { BODY, H2, LABEL, SECTION, WRAP, primary } from "@/components/marketing/home/ui";

const ROW = 52;
/** Ruled paper: one line per row, so every fact sits on its own rule. */
const RULED: React.CSSProperties = {
  backgroundColor: "#eceae3",
  backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${ROW - 1}px, rgba(9,9,9,0.16) ${ROW - 1}px ${ROW}px)`,
};

function Column({ title, items, mark }: { title: string; items: readonly string[]; mark: "+" | "-" }) {
  return (
    <div>
      <p className={`${LABEL} flex items-center`} style={{ height: ROW }}>{title}</p>
      <ul>
        {items.map((item) => (
          <li key={item} className="flex items-center gap-4 text-[15px] leading-5 md:text-base" style={{ minHeight: ROW }}>
            <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center border-2 border-[#090909] font-mono text-sm leading-none ${mark === "+" ? "bg-[#090909] text-[#eceae3]" : ""}`}>
              {mark === "+" ? "+" : "−"}
            </span>
            <span>
              <span className="sr-only">{mark === "+" ? "Does: " : "Doesn't: "}</span>
              {item}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The fine print as a ruled sheet on the drafting paper: the heading and a way back to the link
 * maker on the left, and on the right a lined page with a margin rule, what the link does above
 * the fold line and what it doesn't below.
 */
export function ReferSheet() {
  return (
    <section className={`${SECTION} text-[#090909]`} aria-labelledby="refer-fine">
      <div className={`${WRAP} grid gap-12 py-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-16 md:py-10`}>
        <div>
          <h2 id="refer-fine" className={H2}>The fine print.</h2>
          <p className={`mt-6 max-w-md text-[#090909]/75 ${BODY}`}>It is a small thing today: the link tells us who brought someone in. There is no reward yet, so there is nothing to claim.</p>
          <a href="#refer-make" className={`mt-8 ${primary("cream")}`}>Make your link</a>
        </div>
        <div className="relative border-2 border-[#090909] shadow-[10px_10px_0_0_#090909]" style={RULED}>
          <span aria-hidden="true" className="absolute inset-y-0 left-9 w-0.5 bg-[#090909]/30 md:left-16" />
          <div className="pl-14 pr-4 md:pl-24 md:pr-8" style={{ paddingBlock: ROW }}>
            <Column title="The link does" items={LINK_FACTS.does} mark="+" />
            <div style={{ height: ROW }} />
            <Column title="The link doesn't" items={LINK_FACTS.never} mark="-" />
          </div>
        </div>
      </div>
    </section>
  );
}
