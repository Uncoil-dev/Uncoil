import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { RegionPage } from "@/components/cloud/region-pages";
import { getAvailableRegions, UNCOIL_REGIONS } from "@/lib/regions";
import { safeRelativePath } from "@/lib/navigation-context";
import { parseSignedInRegion, SIGNED_IN_HINT_COOKIE } from "@/lib/signed-in-hint";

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
  const regions = getAvailableRegions();
  // Someone already signed in, or anyone while there is nothing to pick, skips the region page:
  // straight to the region, to the page they asked for.
  const signedInRegion = parseSignedInRegion((await cookies()).get(SIGNED_IN_HINT_COOKIE)?.value);
  const directRegion = signedInRegion ?? (regions.length === 1 ? regions[0].id : null);
  if (directRegion) {
    // No `next` is "build a real project", which continues at the Sandbox/Build step.
    // Signed in and asking to sign in or up means the dashboard.
    const wanted = typeof requested !== "string" ? "/cloud/mode" : signedInRegion && AUTH_ENTRY_PATHS.includes(requestedPath) ? "/dashboard" : requested;
    // A local site goes to the local cloud, as picking a region does.
    const origin = process.env.NODE_ENV === "production" ? UNCOIL_REGIONS[directRegion].origin : (process.env.UNCOIL_LOCAL_CLOUD_ORIGIN ?? "http://localhost:4000");
    redirect(`${origin}${safeRelativePath(wanted, signedInRegion ? "/dashboard" : "/cloud/mode")}`);
  }
  const next = AUTH_ENTRY_PATHS.includes(requestedPath) ? requestedPath : "/cloud/mode";
  return <RegionPage regions={regions} next={next} intent="build" />;
}
