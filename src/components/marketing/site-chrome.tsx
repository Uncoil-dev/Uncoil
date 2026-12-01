"use client";

import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { LandingFooter } from "@/components/marketing/landing/landing-footer";
import { LandingNav } from "@/components/marketing/landing/landing-nav";
import { usesOverlayNav } from "@/lib/homepage";
import { FooterTrace } from "@/components/marketing/chrome/footer-trace";
import { FooterCurtain } from "@/components/marketing/chrome/footer-curtain";
import { FooterLogoFirst, FooterRunLog, FooterStatement, FooterWaterfall } from "@/components/marketing/chrome/footer-variants";
import { LandingFooter as OriginalFooter } from "@/components/marketing/chrome/original/landing-footer";
import { LandingNav as OriginalNav } from "@/components/marketing/chrome/original/landing-nav";
import { FooterBigFive, FooterLogoLed, FooterOneLine, FooterSplit, FooterTrim } from "@/components/marketing/chrome/original/footer-takes";
import { FooterBlocks, FooterReceipt, FooterSpine, FooterStripes, FooterTicker } from "@/components/marketing/chrome/original/footer-bold";
import { FooterBars, FooterBoard, FooterCity, FooterField, FooterVisit } from "@/components/marketing/chrome/original/footer-new";
import { FooterCityFlow, FooterCityGlobe, FooterCityLive } from "@/components/marketing/chrome/original/footer-city";
import { FOOTER_GRAND } from "@/components/marketing/chrome/original/footer-grand";
import { FOOTER_FRESH } from "@/components/marketing/chrome/original/footer-fresh";
import { FOOTER_WORLD } from "@/components/marketing/chrome/world/footer-world";
import { useVariant } from "@/components/marketing/chrome/variant";

const FOOTER_OPTIONS = [FooterTrace, FooterLogoFirst, FooterWaterfall, FooterStatement, FooterRunLog, FooterCurtain, OriginalFooter, FooterTrim, FooterOneLine, FooterLogoLed, FooterSplit, FooterBigFive, FooterStripes, FooterReceipt, FooterTicker, FooterBlocks, FooterSpine, FooterCity, FooterField, FooterVisit, FooterBoard, FooterBars, FooterCityLive, FooterCityFlow, FooterCityGlobe, ...FOOTER_GRAND, ...FOOTER_FRESH, ...FOOTER_WORLD];

function Footer() {
  const Option = FOOTER_OPTIONS[useVariant("footer") - 1];
  return Option ? <Option /> : <LandingFooter />;
}

function Nav({ solidAlways }: { solidAlways?: boolean }) {
  const menu = useVariant("menu");
  return menu >= 7 ? <OriginalNav solidAlways={solidAlways} take={menu - 7} /> : <LandingNav solidAlways={solidAlways} />;
}

// The chat widget is closed until clicked, so it does not need to block page load.
const SiteAssistant = dynamic(() => import("@/components/marketing/site-assistant").then((module) => module.SiteAssistant), { ssr: false });

export function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isDashboard = pathname === "/admin" || pathname.startsWith("/dashboard") || pathname.startsWith("/uncoil-preview");
  const isPlayground = pathname.startsWith("/playground") || pathname.startsWith("/demo/project");
  const isOnboarding = pathname.startsWith("/onboarding");
  const isCloudDirectory = pathname.startsWith("/cloud");
  const isCheckout = pathname.startsWith("/pricing/checkout") || pathname.startsWith("/health-report/r/");
  const isAuth = ["/sign-in", "/sign-up", "/forgot-password", "/reset-password", "/accept-invitation", "/auth/error", "/share"].some((route) => pathname.startsWith(route));

  if (isDashboard || isPlayground || isOnboarding || isCheckout || isAuth || isCloudDirectory) return <>{children}</>;

  if (usesOverlayNav(pathname)) {
    return (
      <>
        <Nav />
        {children}
        <Footer />
        <SiteAssistant />
      </>
    );
  }

  return (
    <>
      <Nav solidAlways />
      <div className="h-16 bg-[#090909]" aria-hidden="true" />
      {children}
      <Footer />
      <SiteAssistant />
    </>
  );
}
