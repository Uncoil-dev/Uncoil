import Link from "next/link";
import { pricingCheckoutHref } from "@/lib/billing-links";

/**
 * The two calls to action pinned over the sample project. Class names must not contain "bg-white":
 * the dark dashboard shell repaints any element whose class includes it, which hid the Pro button.
 */
export function DemoUpgradeLinks() {
  return (
    <div className="fixed bottom-4 right-4 z-20 flex flex-wrap items-stretch justify-end gap-2 font-mono text-[11px] uppercase tracking-[0.1em]">
      <Link href="/sign-up" className="flex items-center gap-2 border border-[#f4d44d] bg-[#090909] px-3 py-2 !text-[#f4d44d] hover:!bg-[#f4d44d] hover:!text-[#090909]">
        <span className="size-1.5 animate-pulse bg-[#5BE3A0]" aria-hidden="true" />Sample data · Start your own free →
      </Link>
      <Link href={pricingCheckoutHref("pro", "monthly")} className="flex items-center gap-2 border border-[#f4d44d] bg-[#f4d44d] px-3 py-2 !text-[#090909] hover:!bg-[#fff4b5]">
        Start Pro · $19 →
      </Link>
    </div>
  );
}
