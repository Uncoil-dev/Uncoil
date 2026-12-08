import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { H2, primary } from "../ui";
import { GROUPS } from "./stack-data";
import { HEAD, LINE, Sprite, type ArtName } from "./stack-art";

// Take 4 · The index. A printed catalogue of everything Uncoil works with: each kind of tool set
// as a pixel word down the left, the tools themselves in large type on the right, every name a
// link to its setup page. The real runs list peeks in from the right edge of the page.

const WORD: Record<string, string> = { languages: "Languages", gateways: "Gateways", frameworks: "Frameworks", providers: "Models", coding: "Coding agents", alerts: "Alerts" };
const ICON: Record<string, ArtName> = { languages: "code", gateways: "route", frameworks: "graph", providers: "model", coding: "terminal", alerts: "bell" };

export function StackV4() {
  return (
    <section id="works-with" className="px-5 py-24 md:px-10 md:py-32" aria-labelledby="stack-v4-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,8.5fr)_minmax(0,3.5fr)] lg:gap-10">
          <h2 id="stack-v4-title" className={H2}>{HEAD}</h2>
          <p className="max-w-[40ch] text-lg leading-8 text-black/75 lg:pb-2">{LINE}</p>
        </div>

        <div className="relative mt-14 md:mt-20">
          <ul className="border-b-2 border-[#090909]">
            {GROUPS.map((g) => (
              <li key={g.id} className="grid gap-x-8 gap-y-3 border-t-2 border-[#090909] py-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:py-7 lg:grid-cols-[minmax(0,3fr)_minmax(0,5.5fr)_minmax(0,3.5fr)]">
                <h3 className="flex items-center gap-3 self-start font-pixel text-[clamp(1.75rem,2.6vw,2.5rem)] leading-none tracking-[-0.06em]">
                  <Sprite name={ICON[g.id]} className="size-7" />
                  {WORD[g.id]}
                </h3>
                <p className="text-[clamp(1.25rem,1.9vw,1.75rem)] leading-[1.35] tracking-[-0.02em]">
                  {g.tools.map((t, k) => (
                    <span key={t.name}>
                      <Link href={t.href} className="decoration-2 underline-offset-[0.18em] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">{t.name}</Link>
                      {k < g.tools.length - 1 && <>{"\u00a0"}<span aria-hidden="true" className="text-black/25">/</span> </>}
                    </span>
                  ))}
                  {g.more && (
                    <>
                      {"\u00a0"}
                      <span aria-hidden="true" className="text-black/25">/</span>{" "}
                      <Link href={g.more} className="text-black/50 hover:text-black hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">and more</Link>
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>

          {/* The real runs list, laid over the empty right edge of the ledger and running off the page. */}
          <figure className="relative mt-12 bg-[#090909] p-2 shadow-[10px_10px_0_0_#090909] lg:absolute lg:left-[calc(71%+2rem)] lg:top-10 lg:mt-0 lg:w-[56rem] lg:p-3">
            <Image
              src="/images/product-screens/tracing-2.webp"
              alt="The runs page in Uncoil: traces over time, ok and with errors, and the error groups below."
              width={2000}
              height={985}
              sizes="(min-width: 1024px) 900px, 100vw"
              className="block h-auto w-full"
            />
          </figure>
        </div>

        <div className="mt-12 flex flex-wrap items-center gap-x-8 gap-y-4">
          <Link href="/integrations" className={primary("cream")}>
            See every setup page <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <p className="text-[15px] text-black/70">Every name above opens its own setup page.</p>
        </div>
      </div>
    </section>
  );
}
