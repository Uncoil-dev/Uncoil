import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { PageTitle } from "@/components/dashboard/page-title";
import { cn } from "@/lib/utils";

/** Buttons and fields of the settings pages. density.css makes them a little smaller on computers. */
export const settingsButton = "inline-flex h-8 shrink-0 items-center justify-center gap-2 border border-[#262C35] px-3 text-[12.5px] !text-[#E6E9EE] transition-colors hover:border-[#6B7380] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4D44D] disabled:cursor-not-allowed disabled:opacity-40 max-[700px]:h-10";
export const settingsPrimary = "inline-flex h-8 shrink-0 items-center justify-center gap-2 border border-[#F4D44D] bg-[#F4D44D] px-3 text-[12.5px] font-medium !text-[#0B0D10] transition-colors hover:bg-[#fff4b5] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-[#F4D44D] disabled:cursor-not-allowed disabled:border-[#262C35] disabled:bg-transparent disabled:!text-[#6B7380] max-[700px]:h-10";
export const settingsField = "h-8 min-w-0 border border-[#262C35] bg-[#0B0D10] px-2.5 font-mono text-[12.5px] text-[#E6E9EE] outline-none placeholder:text-[#6B7380] focus:border-[#F4D44D] disabled:opacity-60 max-[700px]:h-10 max-[700px]:text-[16px]";

/** One settings page: its name, who or what it is about, and one column of blocks. */
export function SettingsPageFrame({ title, about, menuHref, children }: { title: string; about?: string; /** The settings menu, which is a page of its own on phones. */ menuHref: string; children: ReactNode }) {
  return (
    <div className="min-h-full font-sans text-[#E6E9EE]">
      <header className="flex h-12 items-center gap-3 border-b border-[#1F242C] px-7 max-[700px]:px-4">
        <Link href={menuHref} className="-ml-2 flex h-11 shrink-0 items-center gap-1 px-1 text-[14px] !text-[#8B93A1] min-[701px]:hidden">
          <ChevronLeft className="size-4" aria-hidden /> Settings
        </Link>
        <PageTitle className="shrink-0">{title}</PageTitle>
        {about ? <p className="min-w-0 truncate text-[13px] text-[#8B93A1]">{about}</p> : null}
      </header>
      <div className="grid max-w-[800px] grid-cols-[minmax(0,1fr)] gap-7 px-7 pb-24 pt-4 max-[700px]:px-4">{children}</div>
    </div>
  );
}

/** A named group of rows. The line under the name is for what the rows can't say themselves. */
export function SettingsBlock({ id, title, text, action, tone = "plain", children }: { id?: string; title: string; text?: ReactNode; action?: ReactNode; tone?: "plain" | "danger"; children: ReactNode }) {
  return (
    <section id={id} aria-label={title} className="scroll-mt-4">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-1.5">
        <div className="min-w-0">
          <h2 className={cn("text-[13px] font-semibold", tone === "danger" ? "text-[#FF8A8A]" : "text-[#E6E9EE]")}>{title}</h2>
          {text ? <p className="mt-0.5 max-w-2xl text-[13px] leading-5 text-[#8B93A1]">{text}</p> : null}
        </div>
        {action}
      </div>
      <div className={cn("divide-y divide-[#1F242C] border bg-[#0E1115]", tone === "danger" ? "border-[#FF6B6B]/40" : "border-[#262C35]")}>{children}</div>
    </section>
  );
}

/** What it is on the left, its control on the right. On phones the control goes under the text. */
export function SettingsRow({ name, text, children }: { name: ReactNode; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className={cn("flex items-center justify-between gap-x-6 gap-y-2.5 px-4 py-2.5 max-[700px]:flex-col max-[700px]:items-stretch", text ? "min-h-[60px]" : "min-h-[46px]")}>
      <div className="min-w-0">
        <div className="text-[13px] text-[#E6E9EE]">{name}</div>
        {text ? <div className="mt-0.5 max-w-xl text-[13px] leading-5 text-[#8B93A1]">{text}</div> : null}
      </div>
      {children ? <div className="flex min-w-0 items-center gap-2 min-[701px]:shrink-0 min-[701px]:justify-end max-[700px]:flex-wrap">{children}</div> : null}
    </div>
  );
}

/** Placeholder while a block's data loads. */
export const SettingsLoading = () => <div role="status" aria-label="Loading" className="h-40 animate-pulse border border-[#262C35] bg-[#0E1115]" />;
