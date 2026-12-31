"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { ToolGlyph } from "@/components/marketing/tools/tool-glyph";
import { ICONS } from "@/components/marketing/tools/tool-icons";
import { holdPastedLog } from "@/lib/tools/pasted-log";
import { LOG_CHECKER } from "./links";

/**
 * The way into the free log checker for a visitor who already has a failed run. A log pasted here
 * opens in the checker with its result; left empty, the button opens the checker as it is. Phones
 * only get the button, because nobody has a log on the clipboard there.
 */
export function PasteLog() {
  const router = useRouter();
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        holdPastedLog(text);
        router.push(LOG_CHECKER);
      }}
      className="relative mt-3 grid gap-4 border border-[#eceae3]/12 bg-[#111110] p-5 md:py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto] md:items-center md:gap-6"
    >
      <div className="flex items-center gap-4">
        <ToolGlyph icon={ICONS["agent-log-checker"]} className="size-9" />
        <div>
          <h3 className="text-lg font-medium text-[#eceae3]">Got a failed run of your own?</h3>
          <p id="paste-log-note" className="mt-1 text-[15px] leading-6 text-[#eceae3]/60">No account. The log stays in your browser.</p>
        </div>
      </div>
      <textarea
        aria-label="Log from a failed run"
        aria-describedby="paste-log-note"
        value={text}
        onChange={(e) => setText(e.target.value)}
        // The box is one line high, so a long log shows its first line, not its last.
        onPaste={(e) => {
          const box = e.currentTarget;
          requestAnimationFrame(() => box.scrollTo(0, 0));
        }}
        placeholder="Paste a log or trace"
        rows={1}
        spellCheck={false}
        autoComplete="off"
        className="hidden h-12 w-full resize-none overflow-hidden whitespace-pre border-2 border-[#eceae3]/35 bg-[#090909] px-4 py-0 font-mono text-[13px] leading-[44px] text-[#eceae3] outline-none placeholder:text-[#eceae3]/55 focus:border-[#f4d44d] md:block"
      />
      <button type="submit" className="group inline-flex min-h-12 items-center justify-center gap-2 border-2 border-[#eceae3] px-5 text-[15px] text-[#eceae3] transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">
        Check my log <ArrowRight aria-hidden="true" className="size-4 transition-transform group-hover:translate-x-1" />
      </button>
    </form>
  );
}
