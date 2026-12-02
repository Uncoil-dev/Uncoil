import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import { TrailScene } from "@/components/marketing/chrome/trail-scene";
import { BODY, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const MAIL = "hello@uncoil.dev";
const PRO = plans.find((p) => p.id === "pro")!;

/** Why the price is what it is, in the builder's words. Every claim matches the plans above. */
function Note({ on }: { on: "ink" | "cream" }) {
  const dim = on === "ink" ? "text-[#eceae3]/60" : "text-[#090909]/60";
  return (
    <div>
      <h2 id="closing-note" className={`${dim} ${LABEL}`}>Why it costs what it costs</h2>
      <div className={`mt-5 max-w-xl space-y-3 ${BODY}`}>
        <p>I build Uncoil alone, and I wanted a price I wouldn&apos;t have to think about myself.</p>
        <p>So it&apos;s flat. ${PRO.monthly} a month, no seats, no meter running in the background, and never a bill for going over. If your case doesn&apos;t fit a plan, write to me and we&apos;ll sort it out.</p>
      </div>
      <p className="mt-5 font-pixel text-4xl tracking-[-0.06em]">Kristoffer</p>
      <a href={`mailto:${MAIL}`} className={`mt-3 inline-flex min-h-11 items-center border-b ${on === "ink" ? "border-[#eceae3]" : "border-[#090909]"} hover:bg-[#f4d44d] hover:text-[#090909] ${LABEL}`}>
        {MAIL}
      </a>
    </div>
  );
}

function Cta({ on, founding }: { on: "ink" | "cream"; founding: boolean }) {
  return (
    <div>
      <p className={`${HERO} !text-[clamp(3rem,7vw,6.5rem)]`}>Start free.</p>
      <p className={`mt-4 max-w-md ${on === "ink" ? "text-[#eceae3]/70" : "text-[#090909]/70"} ${BODY}`}>10,000 spans a month, no card. Move up when your agent gets busy.</p>
      <div className="mt-8 flex flex-wrap gap-4">
        <Link href={appHref("/sign-up")} className={primary(on)}>
          Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
        <Link href="/contact" className={secondary(on)}>Talk to us</Link>
      </div>
      {founding && <p className={`mt-6 max-w-md text-[14px] leading-6 ${on === "ink" ? "text-[#eceae3]/70" : "text-[#090909]/70"}`}>Founding members: the first 20 paying teams get 40% off for as long as they stay. Use FOUNDING40 at checkout.</p>}
    </div>
  );
}

// ── 1 · Morning, flag at the end of the path ───────────────────────────────────────────────

function Morning({ founding }: { founding: boolean }) {
  return (
    <section className="bg-[#eceae3] pt-16 text-[#090909] md:pt-24" aria-labelledby="closing-note">
      <div className={`${WRAP} grid gap-14 lg:grid-cols-2 lg:gap-20`}>
        <Note on="cream" />
        <Cta on="cream" founding={founding} />
      </div>
      <TrailScene morning loop={false} target={0.86} flagAt={0.9} stars={0} relief={0.6} className="mt-14 h-[160px] md:h-[200px]" />
    </section>
  );
}

// ── 2 · Night, the robot walks on ──────────────────────────────────────────────────────────

function Night({ founding }: { founding: boolean }) {
  return (
    <section className="bg-[#090909] pt-16 text-[#eceae3] md:pt-24" aria-labelledby="closing-note">
      <div className={WRAP}>
        <Cta on="ink" founding={founding} />
        <div className="mt-16 border-t-2 border-[#eceae3] pt-10"><Note on="ink" /></div>
      </div>
      <TrailScene loop stars={70} relief={0.6} className="mt-14 h-[180px] md:h-[220px]" />
    </section>
  );
}

const LOOKS = [Morning, Night];

/** Candidates for the pricing page's last section, chosen with `n` from 1 to 2. */
export function PricingClosing({ n, founding }: { n: number; founding: boolean }) {
  const Look = LOOKS[n - 1] ?? Morning;
  return <Look founding={founding} />;
}
