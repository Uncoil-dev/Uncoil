import { pageMetadata } from "@/lib/seo";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getDocs } from "@/lib/markdoc-docs";
import { DocsJourney, DocsTerminal } from "@/components/docs/docs-experience";
import { Closing, Eyebrow, Icon } from "@/components/marketing/feature/feature-page";
import type { IconName } from "@/components/marketing/feature/feature-icons";
import { Reveal } from "@/components/marketing/landing/reveal";
import { BODY, H2, H3, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";

export const metadata = pageMetadata({ title: "Uncoil docs: trace AI agents in minutes", description: "Trace AI agents with the TypeScript or Python SDK, OpenTelemetry, or one prompt pasted into Claude Code, Cursor or Codex. See every run, tool call and cost.", path: "/docs" });

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2";
const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;

/** One pixel icon per group of guides; a group without its own gets the page icon. */
const SECTION_ICONS: Record<string, IconName> = {
  "Start here": "flag",
  Instrument: "code",
  Observe: "eye",
  Operate: "gauge",
  Improve: "retry",
  Evaluate: "flask",
  Connect: "plug",
  Deploy: "chip",
  Understand: "search",
};

/**
 * The /docs front page, top to bottom: how to get a first trace, the four steps after it, every
 * guide by group, and how to hand the docs to a coding agent.
 */
export default function DocsRootPage() {
  const docs = getDocs();
  const sections = [...new Set(docs.map((doc) => doc.section))];

  return (
    <div className="overflow-x-clip bg-[#eceae3] text-[#090909]">
      <header className="bg-[#090909] text-[#eceae3]">
        <div className={`${WRAP} pt-10 md:pt-14`}>
          <p className={`text-[#eceae3]/60 ${LABEL}`}>Docs · {docs.length} guides · TypeScript and Python</p>
          <div className="mt-4 grid items-end gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:gap-16">
            <h1 className={`${HERO} !text-[clamp(2.8rem,6vw,5.75rem)]`}>Build agents you can explain.</h1>
            <div>
              <p className={`text-[#eceae3]/75 ${BODY}`}>Record every step your agent takes, see what it cost and find the step that broke.</p>
              <div className="mt-7 flex flex-wrap gap-4">
                <Link href="/docs/quickstart" className={primary("ink")}>
                  Start tracing <Arrow />
                </Link>
                <a href="#guides" className={secondary("ink")}>
                  All {docs.length} guides
                </a>
              </div>
            </div>
          </div>
        </div>
        <div className={`${WRAP} mt-10 pb-16 md:mt-14 md:pb-20`}>
          <DocsTerminal />
        </div>
      </header>

      <DocsJourney />

      <section id="guides" className="scroll-mt-20 pb-16 pt-14 md:pb-24 md:pt-20" aria-labelledby="guides-title">
        <div className={WRAP}>
          <Eyebrow on="cream">All guides</Eyebrow>
          <h2 id="guides-title" className={`mt-6 max-w-4xl ${H2}`}>
            Find it by what you are doing.
          </h2>
          <Reveal className="mt-12 gap-x-16 md:columns-2 xl:columns-3">
            {sections.map((section) => {
              const guides = docs.filter((doc) => doc.section === section);
              return (
                <section key={section} aria-label={section} className="mb-14 break-inside-avoid">
                  <h3 className="flex items-center gap-4 border-b-2 border-[#090909] pb-4">
                    <Icon name={SECTION_ICONS[section] ?? "sheet"} size={36} />
                    <span className="font-pixel text-[1.9rem] leading-none tracking-[-0.05em]">{section}</span>
                    <span className={`ml-auto text-[#090909]/60 ${LABEL}`}>
                      {guides.length} {guides.length === 1 ? "guide" : "guides"}
                    </span>
                  </h3>
                  <ul>
                    {guides.map((doc) => (
                      <li key={doc.slug} className="border-b border-[#090909]/25">
                        <Link href={`/docs/${doc.slug}`} className={`group block py-3.5 transition-[background-color,color,padding] duration-300 hover:bg-[#090909] hover:px-4 hover:text-[#eceae3] ${ring} focus-visible:outline-[#090909]`}>
                          <span className="flex items-center justify-between gap-3 text-[17px] font-medium leading-6">
                            {doc.title}
                            <Arrow />
                          </span>
                          <span className="mt-1 block text-sm leading-6 opacity-70">{doc.description}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </Reveal>

          <aside className="mt-4 grid items-center gap-8 border-2 border-[#090909] bg-[#090909] p-7 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:mt-8 md:p-10 lg:grid-cols-[auto_minmax(0,1fr)_auto]" aria-label="Docs for coding agents">
            <Icon name="chip" size={72} />
            <div>
              <p className={H3}>Give your AI agent the docs.</p>
              <p className={`mt-3 max-w-2xl text-[#eceae3]/75 ${BODY}`}>Claude Code, Cursor and Codex can read every guide here through one read-only connection, so they set Uncoil up correctly.</p>
            </div>
            <Link href="/docs/mcp-server" className={primary("ink")}>
              Install Docs MCP <Arrow />
            </Link>
          </aside>
        </div>
      </section>

      <div className={WRAP} aria-hidden="true">
        <div className="h-0.5 bg-[#090909]" />
      </div>
      <div className="pt-10 md:pt-14">
        <Closing
          label="More to read"
          next={[
            { href: "/docs/quickstart", title: "Quickstart", sub: "Install the SDK and send a first run." },
            { href: "/changelog", title: "Changelog", sub: "Every change to Uncoil, newest first." },
            { href: "/blog", title: "Blog", sub: "How to trace, test and pay for agents in production." },
          ]}
        />
      </div>
    </div>
  );
}
