import Link from "next/link";
import type React from "react";
import { ArrowRight } from "lucide-react";
import { Eyebrow, Icon } from "@/components/marketing/feature/feature-page";
import type { IconName } from "@/components/marketing/feature/feature-icons";
import { BODY, H3, HERO, LABEL, primary } from "@/components/marketing/home/ui";
import { Reveal } from "@/components/marketing/landing/reveal";
import { LegalToc } from "./legal-toc";
import { ReadPlayhead } from "./read-playhead";
import { Stops, type Stop } from "./stops";

export type LegalSection = { id: string; title: string; body: string; bullets?: readonly string[] };

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2";

const Arrow = () => <ArrowRight className="ml-auto size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;
const SECURITY = { href: "/security", label: "Security", sub: "How Uncoil protects what you send.", icon: "gate" } as const;

/** The three legal documents; every legal page shows all three and marks the one being read. */
const DOCUMENTS = [
  { href: "/privacy", label: "Privacy policy", sub: "What we collect and why.", icon: "lock" },
  { href: "/terms", label: "Terms of service", sub: "The rules for using Uncoil.", icon: "sheet" },
  { href: "/cookie-policy", label: "Cookie policy", sub: "What we keep in your browser.", icon: "cookie" },
] as const satisfies readonly { href: string; label: string; sub: string; icon: IconName }[];

/**
 * A legal page, top to bottom: which document this is, the short version in three named points,
 * an optional picture of the policy, the full text beside its contents list, who to ask, and the
 * other documents.
 */
export function LegalDocument({
  current,
  title,
  description,
  updated,
  summary,
  highlights,
  extra,
  sections,
  contact,
}: {
  current: (typeof DOCUMENTS)[number]["href"];
  title: string;
  description: string;
  updated: string;
  summary: string;
  highlights: readonly Stop[];
  extra?: React.ReactNode;
  sections: readonly LegalSection[];
  contact?: { label: string; title: string; href: string; action: string };
}) {
  return (
    <main className="overflow-x-clip bg-[#eceae3] text-[#090909]">
      <ReadPlayhead sections={sections} />
      <header className="bg-[#090909] text-[#eceae3]">
        <div className={`${WRAP} pb-14 pt-16 md:pb-20 md:pt-20`}>
          <p className={`text-[#eceae3]/60 ${LABEL}`}>
            Legal · Updated {updated} · {sections.length} sections
          </p>
          <div className="mt-4 grid items-end gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:gap-16">
            <h1 className={`${HERO} !text-[clamp(2.8rem,6vw,5.75rem)]`}>{title}</h1>
            <p className={`text-[#eceae3]/75 ${BODY}`}>{description}</p>
          </div>
          <nav aria-label="Legal documents" className="mt-12 grid border-l-2 border-t-2 border-[#eceae3] md:mt-16 md:grid-cols-3">
            {DOCUMENTS.map((doc) => {
              const here = doc.href === current;
              return (
                <Link
                  key={doc.href}
                  href={doc.href}
                  aria-current={here ? "page" : undefined}
                  className={`group relative flex items-center gap-5 border-b-2 border-r-2 border-[#eceae3] p-5 transition-colors duration-300 md:p-6 ${here ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/15"} ${ring} focus-visible:outline-[#f4d44d]`}
                >
                  <Icon name={doc.icon} size={48} />
                  <span className="min-w-0">
                    <span className="block font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{doc.label}</span>
                    <span className="mt-2 block text-[15px] opacity-70">{doc.sub}</span>
                  </span>
                  {here ? (
                    <span className={`absolute right-0 top-0 bg-[#f4d44d] px-2.5 py-1.5 ${LABEL}`}>You are here</span>
                  ) : (
                    <Arrow />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <section className="py-14 md:py-20" aria-labelledby="key-points">
        <div className={WRAP}>
          <h2 id="key-points" className="sr-only">Key points</h2>
          <Eyebrow on="cream">The short version</Eyebrow>
          <p className="mt-6 max-w-5xl text-balance font-pixel text-[clamp(1.6rem,2.7vw,2.5rem)] leading-[1.08] tracking-[-0.045em]">{summary}</p>
          <div className="mt-12">
            <Stops on="cream" items={highlights} caption={extra ? undefined : "The robot walks the three points in order. The one it stands over is lit."} />
          </div>
        </div>
      </section>

      {extra ?? (
        <div className={WRAP} aria-hidden="true">
          <div className="h-0.5 bg-[#090909]" />
        </div>
      )}

      <div className={`${WRAP} py-14 md:py-20`}>
        <div className="grid gap-12 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-20">
          <aside className="lg:sticky lg:top-32 lg:self-start">
            <LegalToc items={sections} />
          </aside>
          <div className="min-w-0">
            <Eyebrow on="cream">The full text</Eyebrow>
            <div className="mt-8 border-t-2 border-[#090909]">
              {sections.map((section, index) => (
                <Reveal key={section.id}>
                  <section id={section.id} className="grid scroll-mt-32 gap-4 border-b-2 border-[#090909] py-10 md:grid-cols-[6rem_minmax(0,1fr)] md:py-12">
                    <span className="font-pixel text-5xl leading-none text-[#090909]/30" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div className="max-w-[720px]">
                      <h2 className="font-pixel text-[clamp(1.9rem,3.4vw,2.8rem)] leading-[0.95] tracking-[-0.05em]">{section.title}</h2>
                      <p className="mt-5 text-[17px] leading-8 text-[#090909]/80">{section.body}</p>
                      {section.bullets?.length ? (
                        <ul className="mt-5 space-y-3">
                          {section.bullets.map((item) => (
                            <li key={item} className="flex gap-3 text-base leading-7 text-[#090909]/80">
                              <span className="mt-2.5 size-2 shrink-0 bg-[#f4d44d] outline outline-1 outline-[#090909]" aria-hidden="true" />
                              {item}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </section>
                </Reveal>
              ))}
            </div>
          </div>
        </div>

        {contact ? (
          <Reveal className="mt-14 md:mt-20">
            <aside className="grid items-center gap-8 border-2 border-[#090909] bg-[#090909] p-7 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-10 lg:grid-cols-[auto_minmax(0,1fr)_auto]" aria-label={contact.label}>
            <Icon name={contact.href.startsWith("mailto:") ? "mail" : "lock"} size={72} />
            <div>
              <p className={`text-[#eceae3]/60 ${LABEL}`}>{contact.label}</p>
              <p className={`mt-3 ${H3}`}>{contact.title}</p>
            </div>
            <a href={contact.href} className={primary("ink")}>
              {contact.action} <Arrow />
            </a>
            </aside>
          </Reveal>
        ) : null}
        <nav aria-label="More to read" className="mt-14 md:mt-20">
          <p className={`text-[#090909]/60 ${LABEL}`}>More to read</p>
          <ul className="mt-5 grid border-l-2 border-t-2 border-[#090909] md:grid-cols-3">
            {[...DOCUMENTS.filter((doc) => doc.href !== current), SECURITY].map((doc) => (
              <li key={doc.href} className="border-b-2 border-r-2 border-[#090909]">
                <Link href={doc.href} className={`group flex h-full items-center gap-5 p-5 transition-colors duration-300 hover:bg-[#090909] hover:text-[#eceae3] md:p-6 ${ring} focus-visible:outline-[#090909]`}>
                  <Icon name={doc.icon} size={48} />
                  <span className="min-w-0">
                    <span className="block font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{doc.label}</span>
                    <span className="mt-2 block text-[15px] opacity-70">{doc.sub}</span>
                  </span>
                  <Arrow />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </main>
  );
}
