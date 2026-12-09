import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Icon } from "@/components/marketing/feature/feature-page";
import type { IconName } from "@/components/marketing/feature/feature-icons";
import { Reveal } from "@/components/marketing/landing/reveal";
import { PaperGround } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, H2, H3, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { appHref } from "@/lib/app-links";

const WRAP = "relative mx-auto w-full max-w-[1280px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#090909]";
const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;

type Start = { icon: IconName; name: string; title: string; body: string; links: readonly (readonly [label: string, slug: string])[] };

/** The three ways into the docs. The first trace is the one most people need, so it is the highlighted tile. */
const STARTS: readonly Start[] = [
  { icon: "flag", name: "First trace", title: "Quickstart", body: "Install the SDK, wrap one run and open its trace.", links: [["Quickstart", "quickstart"], ["One-prompt setup", "agent-setup"]] },
  { icon: "code", name: "SDKs", title: "TypeScript and Python", body: "Every option, span type and helper in both SDKs, plus the CLI.", links: [["TypeScript SDK", "typescript"], ["Python SDK", "python"], ["CLI", "cli"]] },
  { icon: "plug", name: "Integrations", title: "Frameworks and providers", body: "Trace the agent framework or model provider you already use.", links: [["Integrations", "integrations"], ["Model providers", "provider-integrations"], ["Claude Code", "claude-code-observability"]] },
];

/** The top of /docs: where to start, as three labelled tiles under the headline. */
export function DocsTop({ count }: { count: number }) {
  return (
    <PaperGround marks="docsTop" rich className="pb-16 pt-14 md:pb-24 md:pt-20">
      <header className={WRAP}>
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-16">
          <h1 className="max-w-[12ch] font-pixel text-[clamp(3rem,6.4vw,6.25rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            Find the doc you need<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </h1>
          <p className={`max-w-[34rem] text-[#090909]/75 ${BODY}`}>
            {count} guides for tracing AI agents with the TypeScript or Python SDK, OpenTelemetry, or one prompt pasted into your coding agent. Start with one of these three.
          </p>
        </div>
        <ol className="mt-12 grid gap-6 md:mt-16 lg:grid-cols-3">
          {STARTS.map((s, i) => (
            <Reveal as="li" key={s.name} delay={i * 0.08} className={`flex flex-col border-2 border-[#090909] p-6 shadow-[6px_6px_0_0_#090909] md:p-7 ${i === 0 ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`}>
              <span className="flex items-center gap-3">
                {i === 0 ? <span className="bg-[#090909] p-1.5 text-[#eceae3]"><Icon name={s.icon} size={32} /></span> : <Icon name={s.icon} size={44} />}
                <span className={LABEL}>{s.name}</span>
              </span>
              <h2 className="mt-6 font-pixel text-[2rem] leading-[0.95] tracking-[-0.05em]">{s.title}</h2>
              <p className="mt-3 text-[15px] leading-6 text-[#090909]/75">{s.body}</p>
              <ul className="mt-auto pt-6">
                {s.links.map(([label, slug]) => (
                  <li key={slug}>
                    <Link href={`/docs/${slug}`} className={`group flex min-h-11 items-center justify-between gap-3 border-t-2 border-[#090909] px-1 transition-colors hover:bg-[#090909] hover:px-3 hover:text-[#eceae3] ${LABEL} ${ring}`}>
                      {label}
                      <Arrow />
                    </Link>
                  </li>
                ))}
              </ul>
            </Reveal>
          ))}
        </ol>
      </header>
    </PaperGround>
  );
}

/** One pixel icon per group of guides; a group without its own gets the page icon. */
const AREA_ICONS: Record<string, IconName> = {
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

type ShelfDoc = { slug: string; title: string; description: string; section: string };

/** Every guide, grouped by area, as a ruled index sheet. */
export function DocsShelf({ docs }: { docs: readonly ShelfDoc[] }) {
  const areas = [...new Set(docs.map((doc) => doc.section))];
  return (
    <PaperGround marks="docsShelf" className="pb-16 pt-12 md:pb-24 md:pt-16">
      <section id="guides" className={`${WRAP} scroll-mt-20`} aria-labelledby="guides-title">
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
          <h2 id="guides-title" className={`max-w-4xl ${H2}`}>Every guide, by area.</h2>
          <p className={`text-[#090909]/60 ${LABEL}`}>{areas.length} areas · {docs.length} guides</p>
        </div>
        <div className="mt-10 border-2 border-[#090909] bg-[#eceae3] shadow-[8px_8px_0_0_#090909] md:mt-12">
          <div className="gap-x-0 p-5 sm:columns-2 md:p-8 lg:columns-3 xl:columns-4">
            {areas.map((area) => {
              const guides = docs.filter((doc) => doc.section === area);
              return (
                <section key={area} aria-label={area} className="mb-8 break-inside-avoid sm:pr-6">
                  <h3 className="flex items-center gap-3 border-b-2 border-[#090909] pb-3">
                    <Icon name={AREA_ICONS[area] ?? "sheet"} size={28} />
                    <span className="font-pixel text-[1.5rem] leading-none tracking-[-0.05em]">{area}</span>
                    <span className={`ml-auto text-[#090909]/55 ${LABEL}`}>{guides.length}</span>
                  </h3>
                  <ul>
                    {guides.map((doc) => (
                      <li key={doc.slug} className="border-b border-[#090909]/20">
                        <Link href={`/docs/${doc.slug}`} title={doc.description} className={`group flex min-h-10 items-center justify-between gap-3 py-2 text-[15px] leading-5 transition-[background-color,color,padding] duration-200 hover:bg-[#090909] hover:px-3 hover:text-[#eceae3] ${ring}`}>
                          {doc.title}
                          <ArrowRight className="size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      </section>
    </PaperGround>
  );
}

/**
 * The dark strip at the end of every docs page: start free on the left, and on the right the docs
 * handed to a coding agent through the read-only docs MCP server.
 */
export function DocsStart() {
  return (
    <section className="relative bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20" aria-labelledby="docs-start-title">
      <DarkField edges="bottom" />
      <div className="relative mx-auto grid w-full max-w-[1280px] gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-16">
        <div>
          <h2 id="docs-start-title" className={H3}>Send your first trace.</h2>
          <p className={`mt-4 max-w-[36rem] text-[#eceae3]/75 ${BODY}`}>Free to start, no card. Your first run shows every step, what it cost and the step that broke.</p>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row">
            <Link href={appHref("/sign-up")} className={primary("ink")}>Start free <Arrow /></Link>
            <Link href="/docs/quickstart" className={secondary("ink")}>Read the quickstart</Link>
          </div>
        </div>
        <aside className="flex gap-5 border-2 border-[#eceae3] bg-[#090909] p-6 md:p-7" aria-label="Docs for coding agents">
          <Icon name="chip" size={52} />
          <div>
            <p className="font-pixel text-[1.6rem] leading-[0.95] tracking-[-0.05em]">Give your coding agent the docs.</p>
            <p className="mt-3 text-[15px] leading-6 text-[#eceae3]/70">Claude Code, Cursor and Codex can read every guide through one read-only connection, so they set Uncoil up correctly.</p>
            <Link href="/docs/mcp-server" className={`group mt-5 inline-flex min-h-11 items-center gap-2 border-b-2 border-[#f4d44d] text-[#eceae3] hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] ${LABEL}`}>
              Install the docs MCP <Arrow />
            </Link>
          </div>
        </aside>
      </div>
    </section>
  );
}
