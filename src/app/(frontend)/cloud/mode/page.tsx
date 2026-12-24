import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { CloudFrame } from "@/components/cloud/region-pages";
import { getAvailableRegions, getUncoilRegion } from "@/lib/regions";

export const metadata: Metadata = {
  title: "Explore or build with Uncoil",
  description: "Open a populated Uncoil Sandbox or create a live regional project.",
  robots: { index: false, follow: false },
};

const CARD = "group relative flex min-h-72 flex-col border-2 p-7 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] sm:p-9";
const LINE = "mt-auto flex items-center gap-2 pt-8 font-mono text-[11px] uppercase tracking-[0.16em]";

export default function CloudModePage() {
  const region = getUncoilRegion();
  const canChangeRegion = getAvailableRegions().length > 1;
  return (
    <CloudFrame step={canChangeRegion ? "Step 2 of 2" : undefined} title="Choose your path" body="Look around a filled-in demo first, or build a live project of your own.">
      <div className="grid gap-6 md:grid-cols-2 md:gap-8">
        <Link href="/demo/project" className={`${CARD} border-[#090909] bg-[#f4d44d] text-[#090909] shadow-[8px_8px_0_0_#eceae3] hover:shadow-[11px_11px_0_0_#eceae3]`}>
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#090909]/70">No account needed</span>
          <span className="mt-8 block font-pixel text-[clamp(3rem,6vw,4.5rem)] leading-[0.85] tracking-[-0.07em]">Sandbox</span>
          <span className="mt-4 block max-w-sm text-[15px] leading-7 text-[#090909]/75">Open the demo project, full of real-looking runs, costs and failures. Nothing to set up.</span>
          <span className={LINE}>Open the demo <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></span>
        </Link>
        <Link href="/sign-up?intent=build&redirect_url=%2Fonboarding" className={`${CARD} border-[#eceae3] bg-[#090909] text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d] hover:shadow-[11px_11px_0_0_#f4d44d]`}>
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#eceae3]/60">{region.name} · {region.location}</span>
          <span className="mt-8 block font-pixel text-[clamp(3rem,6vw,4.5rem)] leading-[0.85] tracking-[-0.07em]">Build</span>
          <span className="mt-4 block max-w-sm text-[15px] leading-7 text-[#eceae3]/70">Make a real project and an API key, and send your first trace in a couple of minutes.</span>
          <span className={`${LINE} text-[#f4d44d]`}>Start building <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></span>
        </Link>
      </div>
      {canChangeRegion ? (
        <Link href="/cloud" className="mt-10 inline-flex min-h-11 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[#eceae3]/60 hover:text-[#eceae3]">
          <ArrowLeft className="size-4" aria-hidden="true" /> Change region
        </Link>
      ) : null}
    </CloudFrame>
  );
}
