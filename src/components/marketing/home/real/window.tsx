import Image from "next/image";
import type { ReactNode } from "react";
import { LABEL } from "../ui";

/** The one screen of the real product on this page: black frame, title bar, hard yellow shadow. */
export function Screen({ src, alt, title, priority, wide, children }: { src: string; alt: string; title: string; priority?: boolean; wide?: boolean; children?: ReactNode }) {
  return (
    <figure className="relative">
      <div className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d,8px_8px_0_2px_#090909] md:shadow-[12px_12px_0_0_#f4d44d,12px_12px_0_2px_#090909]">
        <p className={`flex items-center gap-3 border-b border-[#eceae3]/20 px-4 py-3 ${LABEL}`}>
          <span aria-hidden="true" className="flex gap-1"><i className="size-2 bg-[#eceae3]/30" /><i className="size-2 bg-[#eceae3]/30" /><i className="size-2 bg-[#eceae3]/30" /></span>
          <span>{title}</span>
          <span className="ml-auto text-[#f4d44d]">Example data</span>
        </p>
        <div className="relative">
          <Image src={src} alt={alt} width={2000} height={1250} sizes={wide ? "(min-width: 1280px) 1180px, 100vw" : "(min-width: 1280px) 760px, 100vw"} priority={priority} className="block h-auto w-full" />
          {children}
        </div>
      </div>
    </figure>
  );
}

/** A yellow marker word, as the page marks the one phrase that matters. */
export function Mark({ children }: { children: ReactNode }) {
  return <mark className="bg-transparent bg-[linear-gradient(transparent_36%,#f4d44d_36%,#f4d44d_92%,transparent_92%)] px-[0.08em] text-inherit">{children}</mark>;
}
