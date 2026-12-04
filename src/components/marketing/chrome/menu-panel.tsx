"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { H3, LABEL } from "@/components/marketing/home/ui";
import { MenuEdge, PageIcon } from "./page-icon";
import { TrailScene } from "./trail-scene";

export type MenuContent = {
  img: string;
  feature: { title: string; body: string; href: string; label: string };
  links: readonly (readonly [title: string, body: string, href: string])[];
};

const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[-2px] focus-visible:outline-[#f4d44d]";

/**
 * One open menu, full width: its pages as a sheet of ruled boxes that flip to cream when pointed
 * at, the featured page as a picture card beside them, and the robot walking the homepage's night
 * path along the bottom. Nothing moves under the pointer, so every box is a steady target. A
 * yellow line closes the panel so it stands apart from the page under it.
 */
export function MenuPanel({ name, menu, onPick, walk = true, hover = true }: { name: string; menu: MenuContent; onPick: () => void; walk?: boolean; hover?: boolean }) {
  const nudge = hover ? "transition-transform group-hover:translate-x-1 motion-reduce:transition-none" : "";
  return (
    <div className="bg-[#090909] text-[#eceae3]">
      <div className="mx-auto grid max-w-[1360px] grid-cols-[1fr_minmax(0,340px)] gap-8 px-10 pb-2 pt-8">
        <ul className="grid grid-cols-3 border-l-2 border-t-2 border-[#eceae3]">
          {menu.links.map(([title, body, href], i) => (
            <li key={href} className="border-b-2 border-r-2 border-[#eceae3]">
              <Link href={href} onClick={onPick} className={`group flex h-full items-start gap-4 p-5 transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909] motion-reduce:transition-none ${ring}`}>
                <PageIcon menu={name} index={i} />
                <span className="flex min-w-0 flex-1 flex-col self-stretch">
                  <span className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{title}</span>
                  <span className="mt-2 block text-[14px] leading-5 opacity-75">{body}</span>
                  <span className={`mt-auto flex items-center gap-2 pt-3 ${LABEL}`}>
                    Open <ArrowRight className={`size-3.5 ${nudge}`} aria-hidden="true" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href={menu.feature.href} onClick={onPick} className={`group relative flex min-h-[236px] flex-col justify-end overflow-hidden border-2 border-[#eceae3] p-5 shadow-[6px_6px_0_0_#f4d44d] ${ring}`}>
          <Image src={menu.img} alt="" fill unoptimized sizes="340px" className={`object-cover [image-rendering:pixelated] ${hover ? "transition-transform duration-700 group-hover:scale-105 motion-reduce:transition-none" : ""}`} />
          <span className="absolute inset-0 bg-[linear-gradient(to_top,#090909_34%,rgba(9,9,9,0.35)_70%,rgba(9,9,9,0)_100%)]" aria-hidden="true" />
          <span className={`absolute left-0 top-0 bg-[#f4d44d] px-3 py-2 text-[#090909] ${LABEL}`}>Featured</span>
          <span className={`relative ${H3}`}>{menu.feature.title}</span>
          <span className="relative mt-2 text-[14px] leading-5 text-[#eceae3]/80">{menu.feature.body}</span>
          <span className={`relative mt-4 flex items-center justify-between bg-[#f4d44d] px-4 py-3 text-[#090909] transition-colors group-hover:bg-[#eceae3] group-focus-visible:bg-[#eceae3] ${LABEL}`}>
            {menu.feature.label} <ArrowRight className={`size-4 ${nudge}`} aria-hidden="true" />
          </span>
        </Link>
      </div>
      <TrailScene loop={walk} still={!walk} className="h-[96px]" />
      <MenuEdge />
    </div>
  );
}
