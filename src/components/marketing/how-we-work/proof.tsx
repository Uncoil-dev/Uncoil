import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Statement } from "@/lib/how-we-work";
import { LABEL } from "@/components/marketing/home/ui";

export const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]";

/** The page that backs a statement up, as a small underlined link. */
export function Proof({ proof, on = "ink" }: { proof: Statement["proof"]; on?: "ink" | "cream" }) {
  const className = `inline-flex min-h-8 items-center gap-1.5 ${LABEL} underline underline-offset-4 ${
    on === "cream" ? "decoration-black/40 hover:bg-black hover:text-[#eceae3] focus-visible:outline-[#090909]" : "decoration-[#eceae3]/40 hover:bg-[#f4d44d] hover:text-black"
  } focus-visible:outline-2 focus-visible:outline-offset-4 ${on === "ink" ? "focus-visible:outline-[#f4d44d]" : ""}`;
  const icon = <ArrowUpRight className="size-3" aria-hidden="true" />;
  return proof.href.startsWith("/") ? (
    <Link href={proof.href} className={className}>{proof.label}{icon}</Link>
  ) : (
    <a href={proof.href} rel="noopener" className={className}>{proof.label}{icon}</a>
  );
}
