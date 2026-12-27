"use client";

import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DEMO_PROJECT_ID } from "@/lib/demo/demo-config";
import { Command, Search, ArrowUpRight } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAiAnswers } from "@/hooks/use-hosted-ai";
import { buildCommandItems, queryAfterOpenChange, resolveCommandKey } from "./dashboard-command-menu.helpers";

type CommandMenuProps = { projectId?: string; showTrigger?: boolean; basePath?: string };

/**
 * The dialog lives in the sidebar (one per page, so Ctrl K never opens two). Everything else that
 * wants search renders `showTrigger`, which only asks that dialog to open.
 */
export function DashboardCommandMenu({ projectId, showTrigger = true, basePath }: CommandMenuProps) {
  if (showTrigger) return <CommandTrigger />;
  return <CommandDialog projectId={projectId} basePath={basePath} />;
}

function CommandTrigger() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("uncoil:open-command"))}
      aria-label="Open command menu"
      className="hidden h-8 items-center gap-2 border border-black/15 bg-white px-2.5 font-mono text-[10px] uppercase tracking-widest text-black/55 transition-colors hover:border-black hover:text-black md:flex"
    >
      <Command className="size-3" aria-hidden="true" />
      <span className="sr-only">Command</span>
      <kbd className="border border-black/25 px-1.5 py-0.5 text-[9px] text-black/55">⌘K</kbd>
    </button>
  );
}

function CommandDialog({ projectId, basePath }: { projectId?: string; basePath?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const router = useRouter();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && ["k", "i"].includes(event.key.toLowerCase())) {
        event.preventDefault();
        setOpen(true);
      }
    }
    function onAssistantOpen() { setOpen(true); }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("uncoil:open-command", onAssistantOpen);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("uncoil:open-command", onAssistantOpen); };
  }, []);

  // The demo's Ask AI has built-in answers.
  const aiAnswers = useAiAnswers(projectId) || projectId === DEMO_PROJECT_ID;
  const items = useMemo(() => buildCommandItems(query, projectId, basePath, aiAnswers), [basePath, projectId, query, aiAnswers]);
  const activeIndex = Math.min(active, Math.max(items.length - 1, 0));

  useEffect(() => {
    document.getElementById(`command-menu-option-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function close() {
    setOpen(false);
    setQuery("");
    setActive(0);
  }

  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    const composing = event.nativeEvent.isComposing || event.keyCode === 229;
    const result = resolveCommandKey(event.key, activeIndex, items, composing);
    if (!result) return;
    event.preventDefault();
    setActive(result.active);
    if (result.navigateTo) router.push(result.navigateTo);
    if (result.close) close();
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setQuery((current) => queryAfterOpenChange(next, current));
          if (!next) setActive(0);
        }}
      >
        <DialogContent className="max-w-xl gap-0 overflow-hidden !border-white/20 !bg-[#0b0b0b] p-0 shadow-2xl" showCloseButton={false}>
          <DialogTitle className="sr-only">Dashboard command menu</DialogTitle>
          <DialogDescription className="sr-only">Navigate to a dashboard surface.</DialogDescription>
          <div className="flex items-center gap-3 border-b !border-white/10 px-4">
            <Search className="size-4 !text-white/55" aria-hidden="true" />
            <input
              autoFocus
              value={query}
              onChange={(event) => { setQuery(event.target.value); setActive(0); }}
              onKeyDown={onInputKeyDown}
              role="combobox"
              aria-expanded="true"
              aria-autocomplete="list"
              aria-controls="command-menu-results"
              aria-activedescendant={items.length ? `command-menu-option-${activeIndex}` : undefined}
              placeholder="Search dashboard…"
              aria-label="Search dashboard destinations"
              className="h-14 min-w-0 flex-1 bg-transparent font-mono text-sm !text-white outline-none placeholder:!text-white/45"
            />
            <kbd className="border !border-white/25 px-1.5 py-0.5 font-mono text-[9px] !text-white/55">ESC</kbd>
          </div>
          <div id="command-menu-results" role="listbox" aria-label="Destinations" className="max-h-[420px] overflow-y-auto p-2">
            {items.length ? items.map(([label, href], index) => (
              <Link
                key={href}
                id={`command-menu-option-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                tabIndex={-1}
                href={href}
                onClick={close}
                onMouseMove={() => setActive(index)}
                className={`flex items-center justify-between relative border border-transparent px-3 py-3 font-mono text-xs !text-[#b4b4b4] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/55${index === activeIndex ? " !bg-[#181818] !text-white before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-[#f4d44d]" : ""}`}
              >
                <span>{label}</span>
                <ArrowUpRight className="size-3 !text-white/45" aria-hidden="true" />
              </Link>
            )) : (
              <div className="p-8 text-center font-mono text-[10px] uppercase tracking-widest !text-white/55">No destinations found</div>
            )}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t !border-white/10 px-4 py-2 font-mono text-[9px] uppercase tracking-widest !text-white/45"><span>Navigate workspace surfaces</span><span>⌘K / Ctrl+I assistant</span><span>Ctrl+\ sidebar</span></div>
        </DialogContent>
      </Dialog>
    </>
  );
}
