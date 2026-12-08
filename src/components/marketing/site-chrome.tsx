"use client";

import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { SiteFooter } from "@/components/marketing/chrome/site-footer";
import { MainLandmark, SkipLink } from "@/components/marketing/chrome/main-landmark";
import { LandingNav } from "@/components/marketing/landing/landing-nav";
import { DocAlign } from "@/components/marketing/home/doc-align";
import { isAuthRoute } from "@/lib/auth-routes";
import { usesOverlayNav } from "@/lib/homepage";

// The chat widget is closed until clicked, so it does not need to block page load.
const SiteAssistant = dynamic(() => import("@/components/marketing/site-assistant").then((module) => module.SiteAssistant), { ssr: false });

export function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isDashboard = pathname === "/admin" || pathname.startsWith("/dashboard") || pathname.startsWith("/uncoil-preview");
  const isPlayground = pathname.startsWith("/playground") || pathname.startsWith("/demo/project");
  const isOnboarding = pathname.startsWith("/onboarding");
  const isCloudDirectory = pathname.startsWith("/cloud");
  const isCheckout = pathname.startsWith("/pricing/checkout") || pathname.startsWith("/health-report/r/");
  const isAuth = isAuthRoute(pathname);

  if (isDashboard || isPlayground || isOnboarding || isCheckout || isAuth || isCloudDirectory) return <>{children}</>;

  if (usesOverlayNav(pathname)) {
    return (
      <>
        <SkipLink />
        <LandingNav />
        <MainLandmark>{children}</MainLandmark>
        <SiteFooter />
        <DocAlign />
        <SiteAssistant />
      </>
    );
  }

  return (
    <>
      <SkipLink />
      <LandingNav solidAlways />
      <div className="h-16 bg-[#090909]" aria-hidden="true" />
      <MainLandmark>{children}</MainLandmark>
      <SiteFooter />
      <DocAlign />
      <SiteAssistant />
    </>
  );
}
