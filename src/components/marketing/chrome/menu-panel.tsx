"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LABEL } from "@/components/marketing/home/ui";
import { MenuEdge, PageIcon } from "./page-icon";

export type MenuContent = {
  img: string;
  feature: { title: string; body: string; href: string; label: string };
  links: readonly (readonly [title: string, body: string, href: string])[];
};

const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[-2px] focus-visible:outline-[#f4d44d]";

/**
 * One open menu, full width: its pages as a sheet of ruled boxes that flip to cream when pointed
 * at, and the featured page as a picture card beside them. Nothing moves under the pointer, so every box is a steady target. A
 * yellow line closes the panel so it stands apart from the page under it.
 */
export function MenuPanel({ name, menu, onPick }: { name: string; menu: MenuContent; onPick: () => void }) {
  return (
    <div className="bg-[#090909] text-[#eceae3]">
      <div className="mx-auto grid max-w-[1360px] grid-cols-[1fr_minmax(0,320px)] gap-6 px-10 pb-6 pt-6">
        <ul className="grid grid-cols-3 border-l border-t border-[#eceae3]/25">
          {menu.links.map(([title, body, href], i) => (
            <li key={href} className="border-b border-r border-[#eceae3]/25">
              <Link href={href} onClick={onPick} className={`group flex h-full items-start gap-3.5 px-4 py-3.5 transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909] motion-reduce:transition-none ${ring}`}>
                <PageIcon menu={name} index={i} scale={0.5} />
                <span className="flex min-w-0 flex-1 flex-col self-stretch">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-pixel text-[1.35rem] leading-none tracking-[-0.05em]">{title}</span>
                    <ArrowRight className="size-3.5 shrink-0 -translate-x-1 opacity-0 transition-[opacity,transform] group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 motion-reduce:transition-none" aria-hidden="true" />
                  </span>
                  <span className="mt-1.5 block text-[13px] leading-5 opacity-70">{body}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href={menu.feature.href} onClick={onPick} className={`group relative flex min-h-[200px] flex-col justify-end overflow-hidden border border-[#eceae3]/40 p-4 shadow-[4px_4px_0_0_#f4d44d] ${ring}`}>
          <Image src={menu.img} alt="" fill unoptimized sizes="340px" className="object-cover transition-transform duration-700 [image-rendering:pixelated] group-hover:scale-105 motion-reduce:transition-none" />
          <span className="absolute inset-0 bg-[linear-gradient(to_top,#090909_34%,rgba(9,9,9,0.35)_70%,rgba(9,9,9,0)_100%)]" aria-hidden="true" />
          <span className={`absolute left-0 top-0 bg-[#f4d44d] px-2 py-1 text-[#090909] ${LABEL}`}>Featured</span>
          <span className="relative font-pixel text-[1.9rem] leading-[0.95] tracking-[-0.05em]">{menu.feature.title}</span>
          <span className="relative mt-1.5 text-[13px] leading-5 text-[#eceae3]/75">{menu.feature.body}</span>
          <span className={`relative mt-3 flex items-center justify-between bg-[#f4d44d] px-3 py-2 text-[#090909] transition-colors group-hover:bg-[#eceae3] group-focus-visible:bg-[#eceae3] ${LABEL}`}>
            {menu.feature.label} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
          </span>
        </Link>
      </div>
      <MenuEdge />
    </div>
  );
}
