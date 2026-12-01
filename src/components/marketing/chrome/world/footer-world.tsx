"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { NewsletterCapture } from "@/components/marketing/newsletter-capture";
import { BODY, H2, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { FOOTER_GROUPS } from "../links";
import { Legal } from "../original/footer-takes";
import { LogoForm } from "../original/logo-form";
import { BigRobot } from "./big-robot";
import { KitSprite, Plank } from "./parts";
import { TrailScene } from "./trail-scene";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

function Buttons({ on }: { on: "ink" | "cream" }) {
  return (
    <div className="grid w-full gap-4 sm:flex sm:w-fit sm:flex-wrap">
      <Link href={appHref("/sign-up")} className={primary(on)}>
        Start tracing free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </Link>
      <Link href="/docs" className={secondary(on)}>
        Read the docs
      </Link>
    </div>
  );
}

/** The link groups, each under a label and a full-strength rule, the way the homepage opens a section. */
function Groups({ on, className = "" }: { on: "ink" | "cream"; className?: string }) {
  const rule = on === "ink" ? "bg-[#eceae3]" : "bg-[#090909]";
  return (
    <nav aria-label="Footer" className={`grid grid-cols-2 gap-x-8 gap-y-10 md:grid-cols-5 ${className}`}>
      {FOOTER_GROUPS.map(([title, links]) => (
        <div key={title}>
          <p className={`flex items-center gap-3 ${LABEL}`}>
            {title} <span className={`h-px flex-1 ${rule}`} aria-hidden="true" />
          </p>
          <ul className="mt-4">
            {links.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className={`text-[15px] leading-8 underline-offset-4 hover:underline ${on === "ink" ? "text-[#eceae3]/75 hover:text-[#f4d44d]" : "text-[#090909]/80 hover:text-[#090909]"}`}>{label}</Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Letter({ on }: { on: "ink" | "cream" }) {
  return (
    <div className={`grid content-start gap-4 border-2 p-6 ${on === "ink" ? "border-[#eceae3] bg-[#090909] shadow-[6px_6px_0_0_#f4d44d]" : "border-[#090909] bg-[#eceae3] shadow-[6px_6px_0_0_#090909]"}`}>
      <p className={LABEL}>The dispatch · one email a month</p>
      <p className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">Notes on debugging agents, plus what shipped.</p>
      <NewsletterCapture inverse={on === "cream"} />
    </div>
  );
}

/** The big logo, edge to edge, on the dark band that closes the page. */
function LogoBand() {
  return (
    <div className="bg-[#090909] px-2 pt-2 md:px-4">
      <LogoForm />
    </div>
  );
}

/**
 * Night walk: the homepage's night path runs across the footer. The robot keeps walking it,
 * lighting each stone it crosses, and the logo forms in the dark ground underneath.
 */
export function FooterNightWalk() {
  return (
    <footer className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pt-14 md:pt-20`}>
        <div className="grid items-end gap-10 lg:grid-cols-[1.3fr_0.7fr]">
          <div>
            <h2 className={H2}>See every step<br />your agent takes.</h2>
            <p className={`mt-5 max-w-xl text-[#eceae3]/75 ${BODY}`}>Every run recorded. When one fails, the step that caused it is marked.</p>
            <div className="mt-8">
              <Buttons on="ink" />
            </div>
          </div>
          <Letter on="ink" />
        </div>
        <Groups on="ink" className="mt-16" />
      </div>
      <TrailScene loop flagAt={0.9} className="relative mt-10 h-[168px] md:h-[204px]" />
      <LogoBand />
      <div className={WRAP}>
        <Legal />
      </div>
    </footer>
  );
}

function Strip() {
  const words = ["Start free", "First trace in five minutes", "No card", "See the step that broke"];
  return (
    <Link href={appHref("/sign-up")} aria-label="Start free" className="block overflow-hidden bg-[#f4d44d] py-3 text-[#090909]">
      <span className="flex w-max animate-[chromeMarquee_46s_linear_infinite] items-center whitespace-nowrap font-pixel text-[clamp(2rem,4.4vw,4rem)] leading-none tracking-[-0.06em] hover:[animation-play-state:paused] motion-reduce:animate-none" aria-hidden="true">
        {[0, 1, 2, 3].flatMap((k) =>
          words.map((w) => (
            <span key={`${k}-${w}`} className="flex items-center gap-[0.55em] pr-[0.55em]">
              {w} <Plank />
            </span>
          )),
        )}
      </span>
    </Link>
  );
}

/**
 * Morning: the footer changes colour the way the homepage does. A yellow strip of moving words,
 * then a cream sheet with the links in ruled boxes, the path by day, and the logo on a dark band.
 */
export function FooterMorning() {
  return (
    <footer className="[overflow:clip] bg-[#eceae3] text-[#090909]">
      <Strip />
      <div className={`${WRAP} pt-12 md:pt-16`}>
        <div className="grid items-end gap-10 lg:grid-cols-[1.3fr_0.7fr]">
          <div>
            <h2 className={H2}>See every step<br />your agent takes.</h2>
            <div className="mt-8">
              <Buttons on="cream" />
            </div>
          </div>
          <Letter on="cream" />
        </div>
        <nav aria-label="Footer" className="mt-14 grid grid-cols-2 border-l-2 border-t-2 border-[#090909] md:grid-cols-5">
          {FOOTER_GROUPS.map(([title, links], i) => (
            <div key={title} className="group border-b-2 border-r-2 border-[#090909] p-5 transition-colors duration-200 focus-within:bg-[#090909] focus-within:text-[#eceae3] hover:bg-[#090909] hover:text-[#eceae3]">
              <KitSprite i={i} scale={0.67} />
              <p className="mt-4 font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{title}</p>
              <ul className="mt-3">
                {links.map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} className="text-[15px] leading-7 opacity-75 underline-offset-4 hover:text-[#f4d44d] hover:underline hover:opacity-100">{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <TrailScene loop morning flagAt={0.9} stars={0} className="mt-8 h-[150px] md:h-[180px]" />
      <div className="bg-[#090909] text-[#eceae3]">
        <LogoBand />
        <div className={WRAP}>
          <Legal />
        </div>
      </div>
    </footer>
  );
}

/**
 * Robot: the layout you picked, with the homepage's robot standing tall on the right in place of
 * the cube. It watches your mouse and blinks. The night path runs behind it, and the logo forms below.
 */
export function FooterRobot() {
  return (
    <footer className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className="relative">
        <TrailScene robot={false} stars={90} relief={0.7} className="absolute inset-0" />
        <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#090909_42%,rgba(9,9,9,0)_70%)]" aria-hidden="true" />
        <div className={`${WRAP} relative grid items-end gap-8 pt-14 md:pt-20 lg:grid-cols-[1.25fr_0.75fr]`}>
          <div className="pb-16 md:pb-24">
            <h2 className={H2}>See every step<br />your agent takes.</h2>
            <div className="mt-8">
              <Buttons on="ink" />
            </div>
            <Groups on="ink" className="mt-14" />
          </div>
          <div className="flex justify-center lg:justify-end">
            <BigRobot cell={34} className="mb-[38px] h-auto max-w-[62vw] md:mb-[56px]" />
          </div>
        </div>
      </div>
      <div className={`${WRAP} pt-10`}>
        <div className="max-w-xl">
          <Letter on="ink" />
        </div>
      </div>
      <LogoBand />
      <div className={WRAP}>
        <Legal />
      </div>
    </footer>
  );
}

export const FOOTER_WORLD = [FooterNightWalk, FooterMorning, FooterRobot];
