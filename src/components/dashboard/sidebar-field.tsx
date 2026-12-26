import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** A labelled sidebar field that opens a list: the name of what it is, and what is picked. */
export function SidebarField({ label, value, className, ...props }: { label: string; value: string } & ComponentProps<"button">) {
  return (
    <button type="button" className={cn("group relative block h-[46px] w-full border border-white/15 bg-[#141414] pl-2.5 pr-8 text-left font-mono outline-none hover:border-white/40 focus-visible:border-white/60 data-[state=open]:border-white/40 data-[state=open]:bg-[#1c1c1c]", className)} {...props}>
      <span className="block text-[10px] leading-[13px] !text-[#9a9a9a]">{label}</span>
      <span className="block truncate text-[13px] leading-[17px] !text-[#dedede] group-data-[state=open]:!text-white">{value}</span>
      <ChevronDown className="absolute right-2.5 top-[14px] size-4 opacity-70 group-data-[state=open]:rotate-180" aria-hidden />
    </button>
  );
}
