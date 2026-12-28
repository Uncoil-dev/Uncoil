"use client";

import { Check, ChevronDown, Copy, ExternalLink } from "lucide-react";
import { useSyncExternalStore } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { findTool, TOOLS, type Tool } from "@/lib/open-in-tool";
import { readLocalStorage, writeLocalStorage } from "@/lib/safe-storage";
import { cn } from "@/lib/utils";

const PICK_STORAGE = "uncoil.fixWith";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** The tool this browser used last to fix a run, or nothing when it copied the text. */
export const lastTool = () => findTool(readLocalStorage(PICK_STORAGE));

export function rememberTool(tool?: Tool) {
  writeLocalStorage(PICK_STORAGE, tool?.id ?? "copy");
  listeners.forEach((listener) => listener());
}

const item = "cursor-pointer gap-2.5 px-2.5 py-2 font-[family-name:var(--font-geist-sans)] text-[13.5px] normal-case text-[#E6E9EE] focus:bg-[#ECEAE3] focus:text-[#090909]";

/**
 * Hands a failed run to any coding tool. The big part copies the text, or opens the tool picked last time; the arrow
 * lists the rest. Those links open apps on a computer, so a phone only copies.
 */
export function FixButton({ onCopy, onOpen, className, arrowClassName, wrapClassName, iconClassName, align = "end" }: {
  onCopy: () => void; onOpen: (tool: Tool) => void;
  /** Looks of the big part, its arrow and the box around both. */
  className: string; arrowClassName: string; wrapClassName: string; iconClassName: string;
  /** The side of the button the menu lines up with. */
  align?: "start" | "end";
}) {
  const last = useSyncExternalStore(subscribe, lastTool, () => undefined);
  const pick = (tool?: Tool) => {
    rememberTool(tool);
    if (tool) onOpen(tool); else onCopy();
  };
  const copyLabel = <><Copy className={iconClassName} aria-hidden />Copy fix</>;
  return (
    <>
      <button type="button" onClick={onCopy} title="Copies what broke and what to do, for any coding tool" className={cn(className, wrapClassName, "sm:hidden")}>{copyLabel}</button>
      <span className={cn("inline-flex max-sm:hidden", wrapClassName)}>
        <button type="button" onClick={() => pick(last)} className={className}
          title={last ? `Opens ${last.name} with this failure typed in. Nothing runs until you press Enter.` : "Copies what broke and what to do, for any coding tool"}>
          {last ? <><ExternalLink className={iconClassName} aria-hidden />Open in {last.name}</> : copyLabel}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Other ways to fix it" className={arrowClassName}><ChevronDown className={iconClassName} aria-hidden /></DropdownMenuTrigger>
          <DropdownMenuContent align={align} sideOffset={8} className="w-60 border-[#38404C] bg-[#14181E] text-[#E6E9EE] shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
            <DropdownMenuItem role="menuitemradio" aria-checked={!last} className={item} onSelect={() => pick()}><Copy className="size-4" aria-hidden />Copy fix{last ? null : <Check className="ml-auto size-4" aria-hidden />}</DropdownMenuItem>
            <DropdownMenuSeparator className="bg-[#38404C]" />
            <DropdownMenuLabel className="px-2.5 font-[family-name:var(--font-geist-sans)] text-[12px] normal-case tracking-normal text-[#9BA3AF]">Open in</DropdownMenuLabel>
            {TOOLS.map((tool) => (
              <DropdownMenuItem key={tool.id} role="menuitemradio" aria-checked={last?.id === tool.id} className={`group ${item}`} onSelect={() => pick(tool)}>
                {tool.name}{"note" in tool ? <span className="text-[12px] text-[#9BA3AF] group-focus:text-[#090909]/70">{tool.note}</span> : null}
                {last?.id === tool.id ? <Check className="ml-auto size-4" aria-hidden /> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </>
  );
}
