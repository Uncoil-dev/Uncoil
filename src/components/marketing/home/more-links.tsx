import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { HomeLink } from "./links";
import { LABEL } from "./ui";

/** The small underlined links a section ends on, in the ink or the cream of its ground. */
export function MoreLinks({ links, on, className = "" }: { links: readonly HomeLink[]; on: "ink" | "cream"; className?: string }) {
  const tone = on === "ink" ? "hover:text-[#f4d44d] focus-visible:outline-[#eceae3]" : "hover:text-black/60 focus-visible:outline-[#090909]";
  return (
    <p className={`flex flex-wrap gap-x-8 gap-y-1 ${className}`}>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className={`group inline-flex min-h-11 items-center gap-2 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 ${tone} ${LABEL}`}>
          {l.label} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      ))}
    </p>
  );
}
