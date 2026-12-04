"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { ArrowRight } from "lucide-react";
import { LABEL } from "@/components/marketing/home/ui";
import { NAV_MENUS, NAV_PRICING } from "@/components/marketing/landing/nav-links";
import { PageIcon } from "./page-icon";
import { TrailScene } from "./trail-scene";

const MENUS = Object.entries(NAV_MENUS);
const focus = "outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-[#f4d44d]";
type Here = { section: number; link?: number } | null;

const never = () => () => {};
function readPick() {
  const n = Number(new URLSearchParams(window.location.search).get("phone"));
  return n === 1 || n === 2 || n === 3 ? n : 0;
}
/** Which phone menu layout to show; `?phone=N` picks a preview option. */
export function usePhoneLayout() {
  return useSyncExternalStore(never, readPick, () => 0);
}

function Row({ name, i, title, href, here, onClose, body }: { name: string; i: number; title: string; href: string; here: boolean; onClose: () => void; body?: string }) {
  return (
    <Link href={href} onClick={onClose} aria-current={here ? "page" : undefined} className={`flex items-center gap-4 px-5 py-3 active:bg-[#eceae3] active:text-[#090909] ${focus} ${here ? "bg-[#f4d44d] text-[#090909]" : ""}`}>
      <PageIcon menu={name} index={i} scale={0.6} className={here ? "[&>path:last-child]:fill-[#090909]" : ""} />
      <span className="min-w-0 flex-1">
        <span className="block font-pixel text-[1.35rem] leading-none tracking-[-0.05em]">{title}</span>
        {body && <span className="mt-1 block text-[13px] leading-[18px] opacity-70">{body}</span>}
      </span>
      <ArrowRight className="size-4 shrink-0 opacity-60" aria-hidden="true" />
    </Link>
  );
}

/** Tabs: one row of section tabs, the picked section's pages below, its featured page last. */
export function PhoneTabs({ here, onClose }: { here: Here; onClose: () => void }) {
  const [tab, setTab] = useState(here && here.section < MENUS.length ? here.section : 0);
  const [name, menu] = MENUS[tab];
  return (
    <nav aria-label="Site" className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" aria-label="Sections" className="grid shrink-0 grid-cols-4 border-b-2 border-[#eceae3]">
        {MENUS.map(([n], s) => (
          <button key={n} type="button" role="tab" aria-selected={tab === s} onClick={() => setTab(s)} className={`${LABEL} h-12 border-r-2 border-[#eceae3] last:border-r-0 ${focus} ${tab === s ? "bg-[#eceae3] text-[#090909]" : ""}`}>
            {n}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={name} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ul>
          {menu.links.map(([title, body, href], i) => (
            <li key={href} className="border-b border-[#eceae3]/20">
              <Row name={name} i={i} title={title} body={body} href={href} here={here?.section === tab && here.link === i} onClose={onClose} />
            </li>
          ))}
        </ul>
        <Link href={menu.feature.href} onClick={onClose} className={`relative m-4 flex min-h-[104px] flex-col justify-end overflow-hidden border-2 border-[#eceae3] p-4 ${focus}`}>
          <Image src={menu.img} alt="" fill unoptimized sizes="100vw" className="object-cover opacity-60 [image-rendering:pixelated]" />
          <span className="absolute inset-0 bg-[linear-gradient(to_right,#090909_30%,rgba(9,9,9,0.3)_100%)]" aria-hidden="true" />
          <span className={`absolute left-0 top-0 bg-[#f4d44d] px-3 py-1.5 text-[#090909] ${LABEL}`}>Featured</span>
          <span className="relative font-pixel text-[1.35rem] leading-none tracking-[-0.05em]">{menu.feature.title}</span>
          <span className={`relative mt-2 flex items-center gap-2 text-[#f4d44d] ${LABEL}`}>
            {menu.feature.label} <ArrowRight className="size-3.5" aria-hidden="true" />
          </span>
        </Link>
        <Link href={NAV_PRICING.href} onClick={onClose} className={`flex h-14 items-center justify-between border-t-2 border-[#eceae3] px-5 ${focus} ${here?.section === MENUS.length ? "bg-[#f4d44d] text-[#090909]" : ""}`}>
          <span className="font-pixel text-[1.5rem] leading-none tracking-[-0.05em]">{NAV_PRICING.label}</span>
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </nav>
  );
}

/** Everything at once: every section's pages in one scroll, short rows, and the robot's path at the end. */
export function PhoneAll({ here, onClose }: { here: Here; onClose: () => void }) {
  return (
    <nav aria-label="Site" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {MENUS.map(([name, menu], s) => (
        <section key={name} className="border-b-2 border-[#eceae3] pb-2">
          <h2 className={`${LABEL} px-5 pb-1 pt-5 text-[#eceae3]/60`}>{name}</h2>
          <ul>
            {menu.links.map(([title, , href], i) => (
              <li key={href}>
                <Row name={name} i={i} title={title} href={href} here={here?.section === s && here.link === i} onClose={onClose} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <Link href={NAV_PRICING.href} onClick={onClose} className={`flex h-16 items-center justify-between border-b-2 border-[#eceae3] px-5 ${focus} ${here?.section === MENUS.length ? "bg-[#f4d44d] text-[#090909]" : ""}`}>
        <span className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{NAV_PRICING.label}</span>
        <ArrowRight className="size-5" aria-hidden="true" />
      </Link>
      <TrailScene loop className="h-[128px]" />
    </nav>
  );
}
