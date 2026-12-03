"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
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
  eyebrow: string;
  title: string;
  body: string;
  /** Names the night panel for screen readers. */
  sceneLabel: string;
  /** A roomier form column for pages with code and tables, such as onboarding. */
  wide?: boolean;
  /** Hides the region switch, which only applies to signing in. */
  hideRegion?: boolean;
  children: ReactNode;
};

/**
 * A single-task auth page in the sign-in page's family: the form on cream, a black night panel
 * with one labelled pixel scene beside it (above it on phones). Presentation only.
 */
export function AuthStage({ scene, eyebrow, title, body, sceneLabel, wide, hideRegion, children }: Props) {
  const region = getUncoilRegion(useRegionId());
  const max = wide ? "max-w-[600px]" : "max-w-[440px]";
  const focus = "focus-visible:outline-2 focus-visible:outline-offset-2";

  return (
    <main className={`min-h-svh bg-[#eceae3] text-[#090909] selection:bg-[#090909] selection:text-[#f4d44d] lg:grid ${wide ? "lg:grid-cols-[minmax(600px,46%)_1fr]" : "lg:grid-cols-[minmax(440px,36%)_1fr]"}`}>
      <div className="bg-[#090909] text-[#eceae3] lg:hidden">
        <div className="flex h-16 items-center px-5 sm:px-8">
          <Link href="/" aria-label="Uncoil home" className={`inline-flex min-h-11 items-center ${focus} focus-visible:outline-[#f4d44d]`}>
            <BrandLogo />
          </Link>
        </div>
        <div className="mx-auto w-full max-w-[560px] px-5 pb-5 sm:px-8">{scene}</div>
      </div>

      <section className="relative flex min-h-svh flex-col px-5 pb-6 pt-8 sm:px-8 lg:px-12 lg:py-8 xl:px-16">
        <div className={`mx-auto hidden w-full ${max} lg:block`}>
          <Link href="/" aria-label="Uncoil home" className={`inline-flex min-h-11 items-center ${focus} focus-visible:outline-[#090909]`}>
            <BrandLogo tone="light" />
          </Link>
        </div>
        <h1 className="sr-only lg:hidden">{title}</h1>

        <div className="flex flex-1 items-center py-2 lg:py-8">
          <div className={`${styles.form} mx-auto w-full ${max}`}>{children}</div>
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

      <aside className="relative isolate hidden overflow-hidden bg-[#090909] text-[#eceae3] lg:sticky lg:top-0 lg:flex lg:h-svh lg:flex-col lg:justify-center lg:gap-12 lg:self-start lg:px-10 xl:px-14" aria-label={sceneLabel}>
        <div className="max-w-[34rem]">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#eceae3]/65">{eyebrow}</p>
          <h1 className="mt-5 max-w-[14ch] text-balance font-pixel normal-case text-[clamp(2.4rem,3.8vw,4.2rem)] leading-[0.92] tracking-[-0.07em]">{title}</h1>
          <p className="mt-5 max-w-md text-base leading-7 text-[#eceae3]/80">{body}</p>
        </div>
        <div className="w-full max-w-[640px]">{scene}</div>
      </aside>
    </main>
  );
}
