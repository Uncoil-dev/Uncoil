import type { Metadata } from "next";
import { RegionPage } from "@/components/cloud/region-pages";
import { getAvailableRegions } from "@/lib/regions";

export const metadata: Metadata = {
  title: "Choose your Uncoil region",
  description: "Choose a regional Uncoil cloud before entering Sandbox or Build.",
  alternates: { canonical: "/cloud" },
  robots: { index: false, follow: false },
};

const AUTH_ENTRY_PATHS = ["/sign-in", "/sign-up"];

export default async function CloudRegionPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; v?: string | string[] }> }) {
  // "Sign in" on the marketing site must land on sign-in and "Sign up" on sign-up; anything else keeps the Sandbox/Build step.
  const params = await searchParams;
  const requested = params.next;
  const requestedPath = typeof requested === "string" ? requested.split("?")[0] : "";
  const next = AUTH_ENTRY_PATHS.includes(requestedPath) ? requestedPath : "/cloud/mode";
  const regions = getAvailableRegions();
  // `v` previews the layouts under review; without it the page shows the first.
  const version = typeof params.v === "string" ? params.v : "1";
  return <RegionPage regions={regions} next={next} intent="build" version={version} />;
}
