import { pageMetadata, breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { GRID, GRID_RICH } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { HowWeWorkHero } from "@/components/marketing/how-we-work/hero";
import { PriceStrip } from "@/components/marketing/how-we-work/price-strip";
import { LeaveBento } from "@/components/marketing/how-we-work/leave-bento";
import { DataPath } from "@/components/marketing/how-we-work/data-path";
import { Limits } from "@/components/marketing/how-we-work/limits";
import { HowWeWorkClosing } from "@/components/marketing/how-we-work/closing";

export const metadata = pageMetadata({
  title: "How Uncoil works with customers",
  description: "Public pricing, MIT-licensed code, where data is stored, how to export and delete it, how support works and what Uncoil does not do, each with a source link.",
  path: "/how-we-work",
});

const INK = { backgroundColor: "#090909" };

/** Light and dark in turn, each join a different seam: dissolve, stairs, scan, dissolve, melt. */
export default function HowWeWorkPage() {
  const schema = [breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "How we work", path: "/how-we-work" }])];
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <HowWeWorkHero />
      <SeamBand from={GRID_RICH} to={INK} kind="dissolve" seed={3} />
      <PriceStrip />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={6} />
      <LeaveBento />
      <SeamBand from={GRID} to={INK} kind="scan" seed={4} />
      <DataPath />
      <SeamBand from={INK} to={GRID} kind="dissolve" seed={9} />
      <Limits />
      <SeamBand from={GRID} to={INK} kind="melt" seed={2} />
      <HowWeWorkClosing />
    </div>
  );
}
