"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { H2, LABEL } from "@/components/marketing/home/ui";
import { loadDocsIndex } from "@/components/docs/docs-dock";
import { searchDockLinks, searchDocs, type DockLink, type SearchableDoc } from "@/lib/docs-search";

const SLOTS = 6;

/**
 * The big search on the /docs front page, on a dark band. Results fill six fixed slots under the
 * box, so the band keeps its height while you type. Titles answer at once; the full-text index
 * loads on first use and takes over when it arrives.
 */
export function DocsFind({ links }: { links: DockLink[] }) {
  const router = useRouter();
  const [index, setIndex] = useState<SearchableDoc[] | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const prepare = () => { if (!index) loadDocsIndex().then(setIndex, () => {}); };

  const results = useMemo(() => {
    if (query.trim()) return index ? searchDocs(index, query, SLOTS) : searchDockLinks(links, query, SLOTS);
    return links.slice(0, SLOTS).map((d) => ({ ...d, excerpt: d.description, score: 0 }));
  }, [index, links, query]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const el = event.target as HTMLElement | null;
      const typing = !!el && (/input|textarea|select/i.test(el.tagName) || el.isContentEditable);
      if ((event.key === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !typing)) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <section className="relative bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20" aria-labelledby="docs-find-title">
      <DarkField />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
          <h2 id="docs-find-title" className={H2}>Know what you need?</h2>
          <p className={`text-[#eceae3]/60 max-md:hidden ${LABEL}`}>Press / or ⌘K from anywhere on this page</p>
        </div>
        <div className="mt-10 flex h-16 items-center gap-4 border-2 border-[#eceae3] bg-[#090909] px-5 shadow-[6px_6px_0_0_#f4d44d] focus-within:border-[#f4d44d] md:mt-12 md:h-20 md:px-7">
          <Search className="size-5 shrink-0 text-[#f4d44d]" aria-hidden="true" />
          <label htmlFor="docs-find" className="sr-only">Search the docs</label>
          <input
            ref={inputRef}
            id="docs-find"
            value={query}
            autoComplete="off"
            onFocus={prepare}
            onPointerEnter={prepare}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
              else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
              else if (e.key === "Enter" && results[active]) { e.preventDefault(); router.push(`/docs/${results[active].slug}`); }
              else if (e.key === "Escape") setQuery("");
            }}
            aria-controls="docs-find-results"
            placeholder="Search for a span type, an SDK option, an error…"
            className="min-w-0 flex-1 bg-transparent font-mono text-[15px] outline-none placeholder:text-[#eceae3]/45 md:text-lg"
          />
        </div>
        <p className={`mt-8 text-[#eceae3]/60 ${LABEL}`} aria-live="polite">
          {query.trim() ? `${results.length} ${results.length === 1 ? "match" : "matches"}` : "Or jump to one of these"}
        </p>
        <ul id="docs-find-results" className="mt-4 grid grid-cols-1 border-l-2 border-t-2 border-[#eceae3]/30 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: SLOTS }, (_, i) => {
            const doc = results[i];
            if (!doc) {
              return (
                <li key={`empty-${i}`} aria-hidden="true" className={`h-[104px] border-b-2 border-r-2 border-[#eceae3]/30 p-5 ${i === 0 && query.trim() ? "" : "max-md:hidden"}`}>
                  {i === 0 && query.trim() ? <span className="text-[15px] text-[#eceae3]/60">No guide matches “{query}”. Try a shorter word.</span> : null}
                </li>
              );
            }
            const on = i === active && !!query.trim();
            return (
              <li key={doc.slug} className="border-b-2 border-r-2 border-[#eceae3]/30">
                <Link href={`/docs/${doc.slug}`} onMouseEnter={() => setActive(i)} className={`group flex h-[104px] flex-col justify-center px-5 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] ${on ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3] hover:text-[#090909]"}`}>
                  <span className="flex items-center justify-between gap-3">
                    <span className="truncate text-[16px] font-medium">{doc.title}</span>
                    <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
                  </span>
                  <span className="mt-1.5 line-clamp-2 text-[13px] leading-5 opacity-65">{doc.section} · {doc.excerpt}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
