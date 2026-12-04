import { noIndex, pageMetadata } from "@/lib/seo";
import { PageHeader } from "@/components/marketing/page-header";
import { ReferScene } from "@/components/marketing/growth/scenes";
import { ReferralLinkBuilder } from "@/components/marketing/referral-link-builder";
import { LINK_FACTS } from "@/components/marketing/referral-facts";
import { BODY, H2, LABEL, WRAP } from "@/components/marketing/home/ui";

// A link-maker page with little content of its own, so it stays out of search results.
export const metadata = {
  ...pageMetadata({
    title: "Share Uncoil",
    description: "Make your own Uncoil link to share with a teammate or a friend who runs AI agents.",
    path: "/refer",
  }),
  ...noIndex,
};

function Panel({ title, items, tone }: { title: string; items: readonly string[]; tone: "yes" | "no" }) {
  return (
    <div className="border-2 border-[#eceae3] p-6 shadow-[8px_8px_0_0_#eceae3] transition-colors hover:bg-[#eceae3] hover:text-[#090909] md:p-8">
      <p className={`${LABEL} ${tone === "yes" ? "" : "opacity-70"}`}>{tone === "yes" ? "Yes" : "No"}</p>
      <h3 className="mt-4 font-pixel text-[clamp(1.9rem,3.4vw,3rem)] leading-[0.92] tracking-[-0.06em]">{title}</h3>
      <ul className="mt-6 border-t-2 border-current">
        {items.map((item) => (
          <li key={item} className="flex gap-4 border-b-2 border-current py-4 text-base leading-6">
            <span aria-hidden="true" className="font-mono">{tone === "yes" ? "+" : "-"}</span>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ReferPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <PageHeader eyebrow="Share Uncoil" title="Know someone running agents?" lede="Make a link with your name on it. When someone joins the newsletter through it, we can see who sent them." scene={<ReferScene />} />
      <ReferralLinkBuilder />
      <section className="border-t-2 border-[#eceae3]/25 bg-[#090909] px-5 pb-20 pt-16 text-[#eceae3] md:px-10 md:pb-28 md:pt-24" aria-labelledby="refer-fine">
        <div className={WRAP}>
          <p className={`${LABEL} text-[#f4d44d]`}>03 · The fine print</p>
          <h2 id="refer-fine" className={`mt-6 max-w-3xl ${H2}`}>What the link does, and what it doesn&apos;t.</h2>
          <p className={`mt-6 max-w-xl text-[#eceae3]/75 ${BODY}`}>It is a small thing today: it tells us which people brought someone in.</p>
          <div className="mt-12 grid gap-10 md:grid-cols-2">
            <Panel title="The link does" items={LINK_FACTS.does} tone="yes" />
            <Panel title="The link doesn't" items={LINK_FACTS.doesNot} tone="no" />
          </div>
        </div>
      </section>
    </div>
  );
}
