"use client";

import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { SiteFooter } from "@/components/marketing/chrome/site-footer";
import { LandingNav } from "@/components/marketing/landing/landing-nav";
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
  // The homepage ends on its own call to start, so its footer leaves that out.
  const footerCta = pathname !== "/";

  if (isDashboard || isPlayground || isOnboarding || isCheckout || isAuth || isCloudDirectory) return <>{children}</>;

  if (usesOverlayNav(pathname)) {
    return (
      <>
        <LandingNav />
        {children}
        <SiteFooter cta={footerCta} />
        <SiteAssistant />
      </>
    );
  }

  return (
    <>
      <LandingNav solidAlways />
      <div className="h-16 bg-[#090909]" aria-hidden="true" />
      {children}
      <SiteFooter cta={footerCta} />
      <SiteAssistant />
    </>
  );
}
