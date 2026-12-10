"use client";

import { CalendarClock, Mail, BookOpen, Lightbulb, LifeBuoy } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { helpItems } from "@/components/dashboard/help-menu-items";
import { cn } from "@/lib/utils";

const ICONS = { email: Mail, call: CalendarClock, docs: BookOpen, ideas: Lightbulb } as const;

/** Sidebar "Help" row that opens a small panel: email us, book a call, docs, feature ideas. */
export function HelpMenu({ marketingOrigin, projectId, expanded, rowClass, idleClass, onNavigate }: {
  marketingOrigin: string;
  projectId?: string;
  expanded: boolean;
  rowClass: string;
  idleClass: string;
  onNavigate?: () => void;
}) {
  const items = helpItems(marketingOrigin, projectId);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Help and support"
          title={expanded ? undefined : "Help and support"}
          className={cn(rowClass, expanded ? "mx-2 w-[calc(100%-1rem)] text-left" : "mx-auto w-10 justify-center px-0", idleClass)}
        >
          <LifeBuoy className="size-[16px] shrink-0" strokeWidth={1.7} />
          {expanded ? <span className="truncate">Help</span> : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="right" collisionPadding={8} sideOffset={8} className="w-72">
        <DropdownMenuLabel className="px-2 py-2 normal-case !text-[#dedede]">
          <span className="block text-[12px]">Stuck or curious?</span>
          <span className="block text-[10px] opacity-55">Talk to the person who builds Uncoil.</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.map((item) => {
          const Icon = ICONS[item.id as keyof typeof ICONS];
          const external = item.href.startsWith("http");
          return (
            <DropdownMenuItem key={item.id} asChild>
              <a
                href={item.href}
                {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
                onClick={onNavigate}
                className={cn("items-start gap-3 py-2", item.id === "call" && "border-l-2 border-[#f4d44d]")}
              >
                <Icon className="mt-0.5 size-4" strokeWidth={1.7} />
                <span className="flex flex-col gap-0.5 normal-case">
                  <span className="text-[12px] uppercase">{item.title}</span>
                  <span className="text-[10px] opacity-55">{item.hint}</span>
                </span>
              </a>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
