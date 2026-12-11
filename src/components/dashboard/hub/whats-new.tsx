"use client";

import { useEffect, useState } from "react";

import { WHATS_NEW_SEEN_KEY } from "@/components/dashboard/whats-new-panel";
import { readLocalStorage } from "@/lib/safe-storage";
import { unreadCount, type WhatsNewItem } from "@/lib/whats-new";
import { cn } from "@/lib/utils";

const SHOWN = 5;

/** The newest product changes from the public changelog, with a yellow square on the ones not yet opened. */
export function WhatsNew() {
  const [items, setItems] = useState<WhatsNewItem[] | null>(null);
  const [seen, setSeen] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/changelog/whats-new.json")
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
      .then((data: WhatsNewItem[]) => {
        if (cancelled) return;
        setSeen(readLocalStorage(WHATS_NEW_SEEN_KEY));
        setItems(Array.isArray(data) ? data : []);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return <WhatsNewView items={items} seen={seen} />;
}

/** Renders the list; `items` is null while loading. */
export function WhatsNewView({ items, seen }: { items: WhatsNewItem[] | null; seen: string | null }) {
  const unread = items ? unreadCount(items, seen) : 0;
  const shown = (items ?? []).slice(0, SHOWN);

  return (
    <section aria-labelledby="hub-whats-new" className="border border-[#262C35] bg-[#0E1115]">
      <header className="flex items-center justify-between border-b border-[#1F242C] px-4 py-3">
        <h2 id="hub-whats-new" className="font-mono text-[11px] uppercase tracking-widest text-[#E6E9EE]">
          What&apos;s new
        </h2>
        {unread > 0 ? (
          <span data-testid="hub-whats-new-unread" className="font-mono text-[11px] text-[#F4D44D]">
            {unread} new
          </span>
        ) : null}
      </header>
      {items === null ? (
        <div className="h-[220px]" aria-busy="true" />
      ) : shown.length === 0 ? (
        <p className="px-4 py-8 text-center font-mono text-[11px] uppercase tracking-widest text-[#6B7380]">
          Nothing new yet
        </p>
      ) : (
        <ul>
          {shown.map((item, i) => (
            <li key={item.lead} className="flex gap-3 border-b border-[#1F242C] px-4 py-3 last:border-b-0">
              <span
                aria-hidden
                className={cn("mt-1.5 size-1.5 shrink-0", i < unread ? "bg-[#F4D44D]" : "bg-[#262C35]")}
              />
              <div className="min-w-0">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#6B7380]">
                  {item.kind} · {item.area}
                </div>
                <p className="mt-0.5 text-[13px] leading-snug text-[#E6E9EE]">{item.lead}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <a
        href="https://www.uncoil.dev/changelog"
        className="block border-t border-[#1F242C] px-4 py-2.5 font-mono text-[11px] uppercase tracking-widest text-[#8B93A1] transition-colors hover:text-[#E6E9EE]"
      >
        Full changelog
      </a>
    </section>
  );
}
