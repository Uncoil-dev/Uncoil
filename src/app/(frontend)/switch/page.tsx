import {
  pageMetadata,
  breadcrumbJsonLd,
  faqJsonLd,
  jsonLdString,
} from "@/lib/seo";
import { switchFaq as faq } from "@/lib/seo-pages";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { SwitchHero } from "@/components/marketing/switch/switch-hero";
import { SwitchTools } from "@/components/marketing/switch/switch-tools";
import { SwitchCode } from "@/components/marketing/switch/switch-code";
import { SwitchTimeline } from "@/components/marketing/switch/switch-timeline";
import { SwitchImport } from "@/components/marketing/switch/switch-import";
import { SwitchFaq } from "@/components/marketing/switch/switch-faq";

export const metadata = pageMetadata({
  title: "Switch to Uncoil: move from Langfuse, LangSmith or Helicone",
  description:
    "A step-by-step guide to moving AI agent tracing to Uncoil from Langfuse, LangSmith, Helicone or plain OpenTelemetry. Run both, then switch off the old one.",
  path: "/switch",
});

const INK = { backgroundColor: "#090909" };

/**
 * Switch to Uncoil, built from the homepage's parts. Each section answers one question: can I move
 * without a rewrite, is there a guide for my tool, how much code changes, how do I run both safely,
 * can I bring my history, and what breaks when I switch.
 */
export default function SwitchPage() {
  const schema = [
    breadcrumbJsonLd([
      { name: "Uncoil", path: "/" },
      { name: "Switch to Uncoil", path: "/switch" },
    ]),
    faqJsonLd(faq),
  ];
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }}
      />
      <SwitchHero />
      <PaperGround marks="moveFrom">
        <SwitchTools />
      </PaperGround>
      <PaperGround marks="swap">
        <SwitchCode />
      </PaperGround>
      <SeamBand from={GRID} to={INK} kind="stairs" seed={3} />
      <SwitchTimeline />
      <SeamBand from={INK} to={GRID} kind="dissolve" seed={4} />
      <PaperGround marks="history">
        <SwitchImport />
      </PaperGround>
      <PaperGround marks="leaving">
        <SwitchFaq items={faq} />
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={6} />
    </div>
  );
}
