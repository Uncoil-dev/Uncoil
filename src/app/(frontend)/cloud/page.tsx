import type { Metadata } from "next";
import { RegionPage } from "@/components/cloud/region-pages";
import type { RoomLook } from "@/components/cloud/server-room";
import { getAvailableRegions } from "@/lib/regions";

export const metadata: Metadata = {
  title: "Choose your Uncoil region",
  description: "Choose a regional Uncoil cloud before entering Sandbox or Build.",
  alternates: { canonical: "/cloud" },
  robots: { index: false, follow: false },
};

const AUTH_ENTRY_PATHS = ["/sign-in", "/sign-up"];

export default async function CloudRegionPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; bg?: string | string[] }> }) {
  // "Sign in" on the marketing site must land on sign-in and "Sign up" on sign-up; anything else keeps the Sandbox/Build step.
  const params = await searchParams;
  const requested = params.next;
  const requestedPath = typeof requested === "string" ? requested.split("?")[0] : "";
  const next = AUTH_ENTRY_PATHS.includes(requestedPath) ? requestedPath : "/cloud/mode";
  const regions = getAvailableRegions();
  // `bg` previews the backgrounds under review; without it the page shows the first.
  const look = (({ "1": "day", "2": "floor", "3": "plan", "4": "night" }) as Record<string, RoomLook>)[typeof params.bg === "string" ? params.bg : "1"] ?? "day";
  return <RegionPage regions={regions} next={next} intent="build" look={look} />;
}
