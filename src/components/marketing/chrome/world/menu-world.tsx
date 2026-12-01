"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { H3, LABEL, primary } from "@/components/marketing/home/ui";
import type { TakeProps } from "../original/menu-takes";
import { KitSprite, Plank } from "./parts";
import { TrailScene } from "./trail-scene";

/**
 * Trail: the six pages stand over the homepage's night path. Point at one and its column flips to
 * cream, while the robot walks along the stones to stand under it.
 */
function Trail({ menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  const n = menu.links.length;
  return (
    <div className="bg-[#090909] text-[#eceae3]">
      <ul className="grid grid-cols-6">
        {menu.links.map(([t, b, href], i) => (
          <li key={href} className="border-r-2 border-[#eceae3] last:border-r-0">
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="group flex h-[236px] flex-col justify-between p-6 transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909]">
              <KitSprite i={i} scale={0.67} />
              <span>
                <span className="block font-pixel text-[2.1rem] leading-none tracking-[-0.06em]">{t}</span>
                <span className="mt-2 block text-[14px] leading-5 opacity-70">{b}</span>
                <span className={`mt-4 flex items-center gap-2 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 ${LABEL}`}>
                  Open <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <TrailScene target={(at + 0.5) / n} className="h-[132px] border-t-2 border-[#eceae3]" />
      <Link href={menu.feature.href} onClick={onPick} className="group flex items-center justify-between gap-8 bg-[#f4d44d] px-8 py-3 text-[#090909]">
        <span className="flex min-w-0 items-center gap-5">
          <span className="font-pixel text-[1.6rem] leading-none tracking-[-0.05em]">{menu.feature.title}</span>
          <Plank />
          <span className="truncate text-[15px]">{menu.feature.body}</span>
        </span>
        <span className={`flex shrink-0 items-center gap-2 ${LABEL}`}>
          {menu.feature.label} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </span>
      </Link>
    </div>
  );
}

/**
 * Daylight: the menu opens as a cream sheet, like the morning half of the homepage. Six ruled
 * boxes that turn black when pointed at, a yellow box for the featured page, and the path by day.
 */
function Daylight({ menu, onPick }: TakeProps) {
  return (
    <div className="bg-[#eceae3] text-[#090909]">
      <div className="mx-auto grid max-w-[1360px] grid-cols-[1fr_minmax(0,340px)] gap-8 px-10 pb-2 pt-8">
        <ul className="grid grid-cols-3 border-l-2 border-t-2 border-[#090909]">
          {menu.links.map(([t, b, href], i) => (
            <li key={href} className="border-b-2 border-r-2 border-[#090909]">
              <Link href={href} onClick={onPick} className="group flex h-full items-start gap-4 p-5 transition-colors duration-150 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:bg-[#090909] focus-visible:text-[#eceae3]">
                <KitSprite i={i} scale={0.67} />
                <span className="flex min-w-0 flex-1 flex-col self-stretch">
                  <span className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{t}</span>
                  <span className="mt-2 block text-[14px] leading-5 opacity-75">{b}</span>
                  <span className={`mt-auto flex items-center gap-2 pt-3 ${LABEL}`}>
                    <span className="group-hover:text-[#f4d44d]">Open</span>
                    <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1 group-hover:text-[#f4d44d]" aria-hidden="true" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-col justify-between border-2 border-[#090909] bg-[#f4d44d] p-6 shadow-[6px_6px_0_0_#090909]">
          <div>
            <p className={LABEL}>Featured</p>
            <p className={`mt-3 ${H3}`}>{menu.feature.title}</p>
            <p className="mt-3 text-[15px] leading-6">{menu.feature.body}</p>
          </div>
          <Link href={menu.feature.href} onClick={onPick} className={`mt-5 flex items-center justify-between border-2 border-[#090909] bg-[#090909] px-4 py-3 text-[#eceae3] transition-colors hover:bg-[#eceae3] hover:text-[#090909] ${LABEL}`}>
            {menu.feature.label} <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
      <TrailScene loop morning stars={0} className="h-[96px]" />
    </div>
  );
}

/**
 * Picker: built like the "does it work with my stack" part of the homepage. A list where the row
 * you point at turns solid yellow, beside a framed window onto the night path.
 */
function Picker({ name, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  const [t, b, href] = menu.links[at];
  return (
    <div className="bg-[#090909] text-[#eceae3]">
      <div className="mx-auto grid max-w-[1360px] grid-cols-2 gap-12 px-10 py-9">
        <div>
          <p className={`flex items-center gap-4 ${LABEL}`}>
            {name} <span className="h-px flex-1 bg-[#eceae3]" aria-hidden="true" />
          </p>
          <ul className="mt-4">
            {menu.links.map(([title, , link], i) => (
              <li key={link} className="border-b border-[#eceae3]/40">
                <Link href={link} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className={`flex h-[52px] items-center justify-between px-4 font-pixel text-[2rem] leading-none tracking-[-0.05em] transition-colors duration-100 ${at === i ? "bg-[#f4d44d] text-[#090909]" : "hover:bg-[#f4d44d] hover:text-[#090909]"}`}>
                  {title}
                  <span className={`size-2.5 bg-[#090909] ${at === i ? "" : "opacity-0"}`} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col border-2 border-[#eceae3] shadow-[6px_6px_0_0_#f4d44d]">
          <TrailScene target={0.12 + (at / (menu.links.length - 1)) * 0.76} className="h-[150px] border-b-2 border-[#eceae3]" />
          <div key={at} className="flex flex-1 flex-col justify-between gap-5 p-6">
            <div className="animate-[chromeIn_.3s_cubic-bezier(.23,1,.32,1)_both]">
              <p className={H3}>{t}</p>
              <p className="mt-3 text-[#eceae3]/75">{b}</p>
            </div>
            <div className="flex flex-wrap items-center gap-6">
              <Link href={href} onClick={onPick} className={`${primary("ink")} !min-h-12`}>
                Open {t} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <Link href={menu.feature.href} onClick={onPick} className={`underline underline-offset-4 hover:text-[#f4d44d] ${LABEL}`}>
                {menu.feature.label}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export const MENU_WORLD = [Trail, Daylight, Picker];
