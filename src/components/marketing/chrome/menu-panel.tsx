"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { H3, LABEL } from "@/components/marketing/home/ui";
import { KitSprite } from "./kit-sprite";
import { TrailScene } from "./trail-scene";

export type MenuContent = {
  feature: { title: string; body: string; href: string; label: string };
  links: readonly (readonly [title: string, body: string, href: string])[];
};

const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[-2px] focus-visible:outline-[#f4d44d]";

/**
 * One open menu, full width: its pages as a sheet of ruled boxes that flip to cream when pointed
 * at, the featured page in a yellow box beside them, and the robot walking the homepage's night
 * path along the bottom. Nothing moves under the pointer, so every box is a steady target.
 */
export function MenuPanel({ menu, onPick }: { menu: MenuContent; onPick: () => void }) {
  return (
    <div className="bg-[#090909] text-[#eceae3]">
      <div className="mx-auto grid max-w-[1360px] grid-cols-[1fr_minmax(0,340px)] gap-8 px-10 pb-2 pt-8">
        <ul className="grid grid-cols-3 border-l-2 border-t-2 border-[#eceae3]">
          {menu.links.map(([title, body, href], i) => (
            <li key={href} className="border-b-2 border-r-2 border-[#eceae3]">
              <Link href={href} onClick={onPick} className={`group flex h-full items-start gap-4 p-5 transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909] motion-reduce:transition-none ${ring}`}>
                <KitSprite i={i} scale={0.67} />
                <span className="flex min-w-0 flex-1 flex-col self-stretch">
                  <span className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{title}</span>
                  <span className="mt-2 block text-[14px] leading-5 opacity-75">{body}</span>
                  <span className={`mt-auto flex items-center gap-2 pt-3 ${LABEL}`}>
                    Open <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-col justify-between border-2 border-[#eceae3] bg-[#f4d44d] p-6 text-[#090909] shadow-[6px_6px_0_0_#eceae3]">
          <div>
            <p className={LABEL}>Featured</p>
            <p className={`mt-3 ${H3}`}>{menu.feature.title}</p>
            <p className="mt-3 text-[15px] leading-6">{menu.feature.body}</p>
          </div>
          <Link href={menu.feature.href} onClick={onPick} className={`mt-5 flex items-center justify-between border-2 border-[#090909] bg-[#090909] px-4 py-3 text-[#eceae3] transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909] ${LABEL}`}>
            {menu.feature.label} <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
      <TrailScene loop className="h-[96px]" />
    </div>
  );
}
