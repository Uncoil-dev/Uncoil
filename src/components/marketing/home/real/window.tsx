import Image from "next/image";
import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { DUR, EASE, LABEL } from "../ui";

export type Note = { x: number; y: number; text: string };

/** The one screen of the real product on this page: black frame, title bar, hard yellow shadow, optional plain-language notes laid on the picture. */
export function Screen({ src, alt, title, width = 2000, height = 1250, priority, wide, notes, children }: { src: string; alt: string; title: string; width?: number; height?: number; priority?: boolean; wide?: boolean; notes?: readonly Note[]; children?: ReactNode }) {
  return (
    <motion.figure className="relative" initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: DUR.base, ease: EASE }}>
      <div className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d,8px_8px_0_2px_#090909] md:shadow-[12px_12px_0_0_#f4d44d,12px_12px_0_2px_#090909]">
        <p className={`flex items-center gap-3 border-b border-[#eceae3]/20 px-4 py-3 ${LABEL}`}>
          <span aria-hidden="true" className="flex gap-1"><i className="size-2 bg-[#eceae3]/30" /><i className="size-2 bg-[#eceae3]/30" /><i className="size-2 bg-[#eceae3]/30" /></span>
          <span>{title}</span>
          <span className="ml-auto text-[#f4d44d]">Example data</span>
        </p>
        <div className="relative">
          <Image src={src} alt={alt} width={width} height={height} sizes={wide ? "(min-width: 1280px) 1180px, 100vw" : "(min-width: 1280px) 760px, 100vw"} priority={priority} className="block h-auto w-full" />
          {notes?.map((n, i) => (
            <motion.span key={n.text} aria-hidden="true" className={`absolute hidden -translate-y-1/2 border-2 border-[#090909] bg-[#f4d44d] px-3 py-1.5 text-black shadow-[3px_3px_0_0_#090909] md:block ${LABEL}`} style={{ left: `${n.x}%`, top: `${n.y}%` }}
              initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.35 + i * 0.12, duration: DUR.fast, ease: EASE }}>
              {n.text}
            </motion.span>
          ))}
          {children}
        </div>
      </div>
    </motion.figure>
  );
}

/** A yellow marker word, as the page marks the one phrase that matters. */
export function Mark({ children }: { children: ReactNode }) {
  return <mark className="bg-transparent bg-[linear-gradient(transparent_36%,#f4d44d_36%,#f4d44d_92%,transparent_92%)] px-[0.08em] text-inherit">{children}</mark>;
}
