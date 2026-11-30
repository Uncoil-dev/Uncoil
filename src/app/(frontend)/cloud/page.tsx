import type { Metadata } from "next";
import Link from "next/link";

import { BrandLogo } from "@/components/brand-logo";
import { RegionOptions } from "@/components/cloud/region-options";
import { getAvailableRegions } from "@/lib/regions";

export const metadata: Metadata = {
  title: "Choose your Uncoil region",
  description: "Choose a regional Uncoil cloud before entering Sandbox or Build.",
  alternates: { canonical: "/cloud" },
  robots: { index: false, follow: false },
};

const AUTH_ENTRY_PATHS = ["/sign-in", "/sign-up"];

export default async function CloudRegionPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  // "Sign in" on the marketing site must land on sign-in and "Sign up" on sign-up; anything else keeps the Sandbox/Build step.
  const requested = (await searchParams).next;
  const requestedPath = typeof requested === "string" ? requested.split("?")[0] : "";
  const next = AUTH_ENTRY_PATHS.includes(requestedPath) ? requestedPath : "/cloud/mode";
  const regions = getAvailableRegions();
  return (
    <main className="min-h-svh bg-[#090909] text-[#eceae3] selection:bg-[#f4d44d] selection:text-black">
      <header className="flex h-16 items-center justify-between border-b border-[#eceae3]/15 px-5 md:px-8">
        <Link href={process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev"} aria-label="Uncoil home" className="inline-flex min-h-11 items-center">
          <BrandLogo />
        </Link>
        <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#eceae3]/60"><span className="max-sm:hidden">Step </span>1 of 2</span>
      </header>
      <div className="px-5 pb-12 pt-8 sm:px-8 md:px-12 lg:pt-10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#f4d44d]">Regional cloud</p>
            <h1 className="mt-4 font-pixel text-[clamp(2.6rem,6vw,5.25rem)] leading-[0.9] tracking-[-0.07em]">Pick where your traces live.</h1>
          </div>
          <p className="max-w-sm text-base leading-7 text-[#eceae3]/75">Your account and its traces live in the region you pick. Next you choose Sandbox or Build.</p>
        </div>
        <div className="mt-6 lg:mt-8">
          <RegionOptions regions={regions} next={next} intent="build" />
        </div>
        <p id="region-note" className="mx-auto mt-6 max-w-6xl font-mono text-[11px] uppercase leading-5 tracking-[0.1em] text-[#eceae3]/55">
          Regions are isolated. Picking another region does not move an existing account or its data.
        </p>
      </div>
    </main>
  );
}
