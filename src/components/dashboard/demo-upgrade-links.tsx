import Link from "next/link";
import { pricingCheckoutHref } from "@/lib/billing-links";

/**
 * The two calls to action on the sample project. On a wide screen they float over the bottom right
 * corner. On a phone they would cover the page's own buttons there, so they sit in the empty strip
 * beside the menu button instead (44px tall, left 44px kept for that button) and scroll away with it.
 * Class names must not contain "bg-white": the dark dashboard shell repaints any element whose class
 * includes it, which hid the Pro button.
 */
export function DemoUpgradeLinks() {
  return (
    <div className="z-20 flex items-stretch justify-end gap-2 font-mono text-[11px] uppercase tracking-[0.1em] max-[700px]:relative max-[700px]:-mt-11 max-[700px]:ml-11 max-[700px]:h-11 max-[700px]:gap-1.5 max-[700px]:py-1 max-[700px]:pr-2 max-[700px]:text-[10px] max-[700px]:tracking-normal min-[701px]:fixed min-[701px]:bottom-4 min-[701px]:right-4">
      <Link href="/sign-up" className="flex items-center gap-2 border border-[#f4d44d] whitespace-nowrap bg-[#090909] px-3 py-2 max-[700px]:px-2 max-[350px]:px-1 !text-[#f4d44d] hover:!bg-[#f4d44d] hover:!text-[#090909]">
        <span className="size-1.5 animate-pulse bg-[#5BE3A0] max-[350px]:hidden" aria-hidden="true" /><span className="max-[700px]:hidden">Sample data ·</span>Start your own free →
      </Link>
      <Link href={pricingCheckoutHref("pro", "monthly")} className="flex items-center gap-2 border border-[#f4d44d] whitespace-nowrap bg-[#f4d44d] px-3 py-2 max-[700px]:px-2 max-[350px]:px-1 !text-[#090909] hover:!bg-[#fff4b5]">
        Start Pro · $19 →
      </Link>
    </div>
  );
}
