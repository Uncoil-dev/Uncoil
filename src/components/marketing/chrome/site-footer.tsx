"use client";

import Link from "next/link";
import { ArrowRight, ArrowUp, ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { NewsletterCapture } from "@/components/marketing/newsletter-capture";
import { BODY, H2, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { FINE_PRINT, FOOTER_GROUPS, GOOGLE_FAVORITES_URL } from "./links";
import { AppVersionLink } from "@/components/dashboard/app-version-link";
import { LogoForm } from "./logo-form";
import { SOCIAL_PROFILES } from "@/lib/about";
import { INK_GRID, InkMarks } from "@/components/marketing/home/paper";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

/**
 * The site footer. The homepage's night path runs across it: the robot keeps walking, lighting
 * each stone it crosses, and the logo forms edge to edge in the dark ground underneath.
 */
export function SiteFooter() {
  return (
    <footer data-doc-grid="" style={INK_GRID} className="relative isolate [overflow:clip] text-[#eceae3]">
      {/* The light sheets' drafting grid, grain and marks, drawn in cream, so the footer is part of the page. */}
      <InkMarks marks="footer" />
      <div className={`${WRAP} pt-14 md:pt-20`}>
        <div className="grid items-end gap-10 lg:grid-cols-[1.3fr_0.7fr]">
          <div>
            <h2 className={H2}>See every step<br />your agent takes.</h2>
            <p className={`mt-5 max-w-xl text-[#eceae3]/75 ${BODY}`}>Every run recorded. When one fails, the step that failed is marked, with its error.</p>
            <div className="mt-8 grid w-full gap-4 sm:flex sm:w-fit sm:flex-wrap">
              <Link href={appHref("/sign-up")} className={primary("ink")}>
                Start tracing free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <Link href="/docs" className={secondary("ink")}>
                Read the docs
              </Link>
            </div>
          </div>
          <div className="grid content-start gap-4 border-2 border-[#eceae3] bg-[#090909] p-6 shadow-[6px_6px_0_0_#f4d44d]">
            <p className={LABEL}>The dispatch · at most one email a month</p>
            <p className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">Notes on debugging agents, plus what shipped.</p>
            <NewsletterCapture />
          </div>
        </div>
        {/* Each group sits under a label and a full-strength rule, the way the homepage opens a section. */}
        <nav aria-label="Footer" className="mt-16 grid grid-cols-2 gap-x-8 gap-y-10 md:grid-cols-5">
          {FOOTER_GROUPS.map(([title, links]) => (
            <div key={title}>
              <p className={`flex items-center gap-3 ${LABEL}`}>
                {title} <span className="h-px flex-1 bg-[#eceae3]" aria-hidden="true" />
              </p>
              <ul className="mt-4">
                {links.map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} className="inline-block text-[15px] leading-8 text-[#eceae3]/75 underline-offset-4 hover:text-[#f4d44d] hover:underline">{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      {/* Edge to edge, as wide as the page, with only a thin band of room above and below. */}
      <div className="px-2 pb-4 pt-12 md:px-4 md:pt-16">
        <LogoForm className="-mb-[3.5%] -mt-[5%]" />
      </div>
      <div className={WRAP}>
        <div className={`flex flex-col gap-4 border-t border-[#eceae3]/15 py-6 text-[#eceae3]/55 md:flex-row md:items-center md:justify-between ${LABEL}`}>
          <div className="grid gap-1.5">
            <span>© {new Date().getFullYear()} Uncoil</span>
            <a href={GOOGLE_FAVORITES_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 w-fit items-center gap-1.5 normal-case tracking-normal underline decoration-[#f4d44d]/60 underline-offset-2 hover:text-[#f4d44d]">
              Add Uncoil to your Google favorites <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </a>
            <div className="flex flex-wrap gap-x-4">
              {SOCIAL_PROFILES.map(([label, url]) => (
                <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center hover:text-[#f4d44d]">{label}</a>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-0">
            {FINE_PRINT.map(([label, href]) => (
              <Link key={href} href={href} className="inline-flex min-h-8 items-center hover:text-[#eceae3]">{label}</Link>
            ))}
            <span className="inline-flex min-h-8 items-center"><AppVersionLink tone="night" /></span>
          </div>
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })} className="inline-flex w-fit items-center gap-2 border border-[#eceae3]/25 px-3 py-2 uppercase hover:bg-[#f4d44d] hover:text-[#090909]">
            Back to top <ArrowUp className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </footer>
  );
}
