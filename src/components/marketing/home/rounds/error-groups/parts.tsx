import Image from "next/image";
import type { ReactNode } from "react";
import { Eyebrow } from "../../eyebrow";
import { AFTER_EYEBROW, BODY, H2, LABEL } from "../../ui";
import { PANEL, PANEL_ALT } from "./data";

/** Eyebrow, headline and a short line, the same opening every take uses. */
export function Head({ id, n, eyebrow, title, line }: { id: string; n: string; eyebrow: string; title: string; line: string }) {
  return (
    <>
      <Eyebrow n={n} on="cream">{eyebrow}</Eyebrow>
      <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
        <h2 id={id} className={`max-w-[15ch] ${H2}`}>{title}</h2>
        <p className={`max-w-sm text-black/75 ${BODY}`}>{line}</p>
      </div>
    </>
  );
}

/** A real product picture in a black frame with a plain black hard shadow, so yellow stays free for one thing. */
export function Frame({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <figure className={`border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#090909] ${className}`}>
      <figcaption className={`flex items-center gap-3 border-b border-[#eceae3]/20 px-4 py-3 ${LABEL}`}>
        <span>{title}</span>
        <span className="ml-auto text-[#eceae3]/55">Example data</span>
      </figcaption>
      <div className="relative overflow-hidden">{children}</div>
    </figure>
  );
}

/** The whole real Error groups panel. */
export function Panel({ sizes = "(min-width: 1280px) 760px, 100vw" }: { sizes?: string }) {
  return <Image src={PANEL.src} alt={PANEL_ALT} width={PANEL.width} height={PANEL.height} sizes={sizes} className="block h-auto w-full" />;
}

/** Where a group row sits on the panel picture, in percent, for outlines and pointers. */
export function rowBox(i: number) {
  return { top: (PANEL.rows[i] / PANEL.height) * 100, height: (PANEL.rowHeight / PANEL.height) * 100 };
}

/** One group row cut from the real panel picture. */
export function RowCrop({ i, alt }: { i: number; alt: string }) {
  return (
    <div className="relative w-full overflow-hidden" style={{ aspectRatio: `${PANEL.width} / ${PANEL.rowHeight}` }}>
      <Image src={PANEL.src} alt={alt} width={PANEL.width} height={PANEL.height} sizes="(min-width: 1280px) 640px, 100vw"
        className="absolute left-0 h-auto w-full max-w-none" style={{ top: `${(-PANEL.rows[i] / PANEL.rowHeight) * 100}%` }} />
    </div>
  );
}
