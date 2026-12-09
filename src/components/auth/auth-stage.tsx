"use client";

import Image from "next/image";
import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { GRID } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { getRegionForHostname, getUncoilRegion, type UncoilRegionId } from "@/lib/regions";
import styles from "./auth-scene-shell.module.css";

const noSubscribe = () => () => {};

/** The region the page was served from; the host is only known in the browser. */
function useRegionId(): UncoilRegionId {
  return useSyncExternalStore(
    noSubscribe,
    () => getRegionForHostname(window.location.host) ?? getUncoilRegion().id,
    () => getUncoilRegion().id,
  );
}

type Props = {
  /** The pixel scene drawn on the night panel: right of the form on desktop, a band above it on phones. */
  scene: ReactNode;
  /** A smaller version of the scene for the band above the form on phones; defaults to `scene`. */
  mobileScene?: ReactNode;
  eyebrow: string;
  title: string;
  body: string;
  /** Names the night panel for screen readers. */
  sceneLabel: string;
  /** A roomier form column for pages with code and tables, such as onboarding. */
  wide?: boolean;
  /** Hides the region switch, which only applies to signing in. */
  hideRegion?: boolean;
  /** A real product screen that hangs off the bottom of the night panel on a yellow hard shadow (desktop only). */
  picture?: { src: string; alt: string; width: number; height: number };
  children: ReactNode;
};

/**
 * A single-task auth page in the sign-in page's family: the form on cream, a black night panel
 * with one labelled pixel scene beside it (above it on phones). Presentation only.
 */
export function AuthStage({ scene, eyebrow, title, body, sceneLabel, wide, hideRegion, picture, mobileScene, children }: Props) {
  const region = getUncoilRegion(useRegionId());
  const max = wide ? "max-w-[600px]" : "max-w-[440px]";
  const focus = "focus-visible:outline-2 focus-visible:outline-offset-2";

  return (
    <main style={GRID} className={`min-h-svh bg-[#eceae3] text-[#090909] selection:bg-[#090909] selection:text-[#f4d44d] lg:grid ${wide ? "lg:grid-cols-[minmax(600px,46%)_1fr]" : "lg:grid-cols-[minmax(440px,36%)_1fr]"}`}>
      <div className="bg-[#090909] text-[#eceae3] lg:hidden">
        <div className="flex h-16 items-center px-5 sm:px-8">
          <Link href="/" aria-label="Uncoil home" className={`inline-flex min-h-11 items-center ${focus} focus-visible:outline-[#f4d44d]`}>
            <BrandLogo />
          </Link>
        </div>
        <div className="mx-auto w-full max-w-[560px] px-5 pb-5 sm:px-8">{mobileScene ?? scene}</div>
      </div>

      <section className="relative flex min-h-svh flex-col px-5 pb-6 pt-8 sm:px-8 lg:px-12 lg:py-8 xl:px-16">
        <div className={`mx-auto hidden w-full ${max} lg:block`}>
          <Link href="/" aria-label="Uncoil home" className={`inline-flex min-h-11 items-center ${focus} focus-visible:outline-[#090909]`}>
            <BrandLogo tone="light" />
          </Link>
        </div>
        <h1 className="sr-only lg:hidden">{title}</h1>

        <div className="flex flex-1 items-start py-2 lg:items-center lg:py-8">
          <div className={`${styles.form} mx-auto w-full ${max} border-2 border-[#090909] bg-[#eceae3] p-6 shadow-[6px_6px_0_0_#090909] sm:p-8`}>{children}</div>
        </div>

        <div className={`mx-auto mt-8 flex w-full ${max} flex-wrap items-center justify-between gap-x-6 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/70`}>
          {hideRegion ? <span /> : <Link href="/cloud?next=/sign-in" className={`inline-flex min-h-11 items-center hover:text-[#090909] ${focus} focus-visible:outline-[#090909]`}>
            {region.flag} {region.shortName} region · Change
          </Link>}
          <Link href={process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev"} className={`inline-flex min-h-11 items-center gap-2 hover:text-[#090909] ${focus} focus-visible:outline-[#090909]`}>
            Back to site <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <aside className={`relative isolate hidden bg-[#090909] text-[#eceae3] lg:sticky lg:top-8 lg:my-8 lg:mr-8 lg:flex lg:h-[calc(100svh-4rem)] lg:flex-col lg:gap-10 lg:self-start lg:px-10 xl:px-14 ${picture ? "lg:justify-start lg:pt-20" : "lg:justify-center"}`} aria-label={sceneLabel}>
        <DarkField edges={picture ? "top" : "both"} />
        {(["left-3 top-3 border-l-2 border-t-2", "right-3 top-3 border-r-2 border-t-2", "bottom-3 left-3 border-b-2 border-l-2", "bottom-3 right-3 border-b-2 border-r-2"] as const).map((corner) => (
          <span key={corner} aria-hidden="true" className={`pointer-events-none absolute size-4 border-[#eceae3]/40 ${corner}`} />
        ))}
        <div className="relative max-w-[34rem]">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#eceae3]/65">{eyebrow}</p>
          <h1 className="mt-5 max-w-[14ch] text-balance font-pixel normal-case text-[clamp(2.4rem,3.8vw,4.2rem)] leading-[0.92] tracking-[-0.07em]">{title}</h1>
          <p className="mt-5 max-w-md text-base leading-7 text-[#eceae3]/80">{body}</p>
        </div>
        <div className="relative w-full max-w-[640px]">{scene}</div>
        {picture ? (
          <Image src={picture.src} alt={picture.alt} width={picture.width} height={picture.height} sizes="680px" className="absolute -bottom-6 left-10 w-[min(680px,calc(100%-5rem))] border-2 border-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] xl:left-14" />
        ) : null}
      </aside>
    </main>
  );
}
