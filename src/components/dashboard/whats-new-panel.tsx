"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { unreadCount, type WhatsNewItem } from "@/lib/whats-new";
import { cn } from "@/lib/utils";

export const WHATS_NEW_SEEN_KEY = "uncoil.whatsnew.seen";

/** Topbar button that lists the newest changes from the changelog and shows a dot until they are opened. */
export function WhatsNewPanel() {
  const [items, setItems] = useState<WhatsNewItem[] | null>(null);
  const [seen, setSeen] = useState<string | null>(null);

  useEffect(() => {
    fetch("/changelog/whats-new.json")
      .then((r) => (r.ok ? r.json() : []))
      .then((data: WhatsNewItem[]) => {
        setSeen(window.localStorage.getItem(WHATS_NEW_SEEN_KEY));
        setItems(data);
      })
      .catch(() => setItems([]));
  }, []);

  const unread = items ? unreadCount(items, seen) : 0;

  function markSeen() {
    if (!items?.length) return;
    window.localStorage.setItem(WHATS_NEW_SEEN_KEY, items[0].lead);
    setSeen(items[0].lead);
  }

  return (
    <DropdownMenu onOpenChange={(open) => !open && markSeen()}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={unread > 0 ? "What's new, unread updates" : "What's new"}
          title="What's new"
          className="relative flex h-8 items-center border border-black/15 bg-white px-2 text-black/60 outline-none transition-colors hover:bg-[#f3f2ed] hover:text-black focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 focus-visible:ring-offset-[#f3f2ed]"
        >
          <Sparkles className="size-4" />
          {unread > 0 ? (
            <span data-testid="whats-new-dot" className="absolute -right-1 -top-1 size-2.5 bg-[#f4d44d] shadow-[0_0_0_2px_#f3f2ed]" />
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[360px] p-0" align="end" sideOffset={8}>
        <div className="border-b border-black/15 p-3">
          <div className="font-mono text-[11px] uppercase tracking-widest text-black">What&apos;s new</div>
          <div className="mt-1 font-mono text-[10px] text-black/55">The latest changes to Uncoil</div>
        </div>
        <ul className="max-h-[420px] overflow-y-auto p-2">
          {(items ?? []).map((item, i) => (
            <li key={item.lead} className="border-b border-black/10 p-2 last:border-b-0">
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-black/55">
                <span className={cn("size-1.5", i < unread ? "bg-[#f4d44d] outline outline-1 outline-black/40" : "bg-black/20")} />
                {item.kind} · {item.area}
              </div>
              <p className="mt-1 text-[13px] leading-snug text-black">{item.lead}</p>
            </li>
          ))}
          {items?.length === 0 ? (
            <li className="p-6 text-center font-mono text-[11px] uppercase tracking-widest text-black/55">Nothing new yet</li>
          ) : null}
        </ul>
        <a
          href="https://www.uncoil.dev/changelog"
          className="block border-t border-black/15 p-3 font-mono text-[11px] uppercase tracking-widest text-black/70 hover:text-black"
        >
          Full changelog
        </a>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
