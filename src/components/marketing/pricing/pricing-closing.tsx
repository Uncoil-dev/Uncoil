import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import { BODY, LABEL, primary } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1280px] px-5 md:px-10";
const MAIL = "hello@uncoil.dev";
const FREE = plans.find((p) => p.id === "free")!;
const PRO = plans.find((p) => p.id === "pro")!;
const LINK = `inline-flex min-h-11 items-center border-b-2 border-[#090909] hover:bg-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`;

/** Why the price is what it is, in the builder's words, as a letter on the paper. Every claim matches the plans above. */
function Letter() {
  return (
    <article aria-labelledby="closing-note" className="border-2 border-[#090909] bg-[#eceae3] p-7 shadow-[10px_10px_0_0_#090909] md:p-10">
      <h2 id="closing-note" className={`text-black/55 ${LABEL}`}>Why it costs what it costs</h2>
      <div className={`mt-6 space-y-4 ${BODY}`}>
        <p>I build Uncoil alone, and I wanted a price I wouldn&apos;t have to think about myself.</p>
        <p>So it&apos;s flat. ${PRO.monthly} a month, no seats, no meter running in the background, and never a bill for going over. If your case doesn&apos;t fit a plan, write to me and we&apos;ll sort it out.</p>
      </div>
      <p className="mt-6 font-pixel text-4xl tracking-[-0.06em]">Kristoffer</p>
      <div className="mt-4 flex flex-wrap gap-x-8 gap-y-1">
        <a href={`mailto:${MAIL}`} className={LINK}>{MAIL}</a>
        <Link href="/how-we-work" className={LINK}>How we work</Link>
        <Link href="/startups" className={LINK}>Startups, students and open source</Link>
      </div>
    </article>
  );
}

/** The last call: start free, with the founding deal beside it while the offer runs. */
function Start({ founding }: { founding: boolean }) {
  return (
    <div className="grid content-center gap-8">
      <p className="font-pixel text-[clamp(3rem,6.4vw,6rem)] leading-[0.88] tracking-[-0.07em]">
        Start free<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
      </p>
      <p className="max-w-sm text-[16px] leading-7 text-black/70">{FREE.spanLimit.toLocaleString("en-US")} spans a month, no card. Move up when your agent gets busy.</p>
      <Link href={appHref("/sign-up")} className={`w-fit ${primary("cream")}`}>
        Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </Link>
      {founding && (
        <div className="max-w-sm bg-[#090909] p-5 text-[#eceae3]">
          <p className={`text-[#eceae3]/60 ${LABEL}`}>Founding members</p>
          <p className="mt-2 font-pixel text-[2.25rem] leading-none tracking-[-0.05em]">FOUNDING40</p>
          <p className="mt-3 text-[14px] leading-6 text-[#eceae3]/75">The first 20 paying teams get 40% off Pro or Team for as long as they stay. Type it at checkout.</p>
        </div>
      )}
    </div>
  );
}

/** The pricing page's last section: the builder's letter beside one last way in. */
export function PricingClosing({ founding }: { founding: boolean }) {
  return (
    <section className="pb-20 pt-16 text-[#090909] md:pb-28 md:pt-20">
      <div className={`${WRAP} grid gap-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-20`}>
        <Letter />
        <Start founding={founding} />
      </div>
    </section>
  );
}
