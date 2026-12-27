"use client";

import { useState, type ReactNode } from "react";
import { copyText } from "@/lib/clipboard";
import { claudeAppLink } from "@/lib/fix-prompt";

const COPY_WAIT_MS = 300;

/**
 * Copies the text, then opens the Claude app with it typed in. Copying comes first because the app takes the focus,
 * and browsers show nothing when no app is installed. Returns whether the text was copied.
 */
export async function openInClaude(text: string, open = (href: string) => window.location.assign(href)) {
  const copied = await Promise.race([copyText(text), new Promise<boolean>((resolve) => setTimeout(resolve, COPY_WAIT_MS, false))]);
  open(claudeAppLink(text));
  return copied;
}

/** The button that hands a failure to Claude, and after the click one line for when nothing opened. */
export function FixWithClaude({ text, className, onUsed, noteClassName = "basis-full text-xs text-[#C9CED6]", children = "Fix with Claude" }: {
  text: string; className: string; onUsed?: () => void; noteClassName?: string; children?: ReactNode;
}) {
  const [after, setAfter] = useState<"copied" | "not copied" | null>(null);
  return (
    <>
      <button type="button" title="Opens the Claude app with this failure typed in. Nothing runs until you press Enter." className={className}
        onClick={() => { onUsed?.(); void openInClaude(text).then((copied) => setAfter(copied ? "copied" : "not copied")); }}>{children}</button>
      <span role="status" className={after ? noteClassName : "sr-only"}>
        {after === "copied" ? "Nothing opened? The text is copied: paste it into any coding agent." : null}
        {after === "not copied" ? <>Nothing opened? <button type="button" className="underline underline-offset-2 max-sm:min-h-10" onClick={() => void copyText(text).then((ok) => { if (ok) setAfter("copied"); })}>Copy the text</button> and paste it into any coding agent.</> : null}
      </span>
    </>
  );
}
