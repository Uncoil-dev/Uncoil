"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

type Box = { contains(node: unknown): boolean };

/** Escape closes the menu, unless one of its own dialogs (Saved views, Columns) is open and should close first. */
export function moreKeyAction(key: string, open: boolean, innerDialogOpen: boolean): "close" | "ignore" {
  return open && key === "Escape" && !innerDialogOpen ? "close" : "ignore";
}

/** True when a press landed outside every given box. */
export function outsidePress(target: unknown, ...boxes: Array<Box | null>): boolean {
  return !boxes.some((box) => Boolean(box?.contains(target)));
}

/** Items that finish their job when pressed carry data-more-close; the menu closes after them. */
export function isActionTarget(target: { closest?: (selector: string) => unknown } | null): boolean {
  return Boolean(target?.closest?.("[data-more-close]"));
}

export function moreLabel(activeCount: number): string {
  return activeCount > 0 ? `More, ${activeCount} quick filter${activeCount === 1 ? "" : "s"} active` : "More";
}

/**
 * The phone-only More button and its sheet. From sm and up the sheet is display: contents, so its children sit in the
 * toolbar exactly as if the wrapper were not there and the button is hidden. On phones the sheet is a panel pinned to
 * the bottom of the viewport; it stays mounted while closed so the controls inside keep their state.
 */
export function TraceMoreMenu({ activeCount, children }: { activeCount: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    sheet.current?.focus({ preventScroll: true });
    const press = (event: PointerEvent) => { if (outsidePress(event.target, button.current, sheet.current)) setOpen(false); };
    const key = (event: KeyboardEvent) => {
      if (moreKeyAction(event.key, true, Boolean(sheet.current?.querySelector('[role="dialog"]'))) === "close") { setOpen(false); button.current?.focus(); }
    };
    // Keyboard focus that leaves the sheet (Tab past its last control) closes it, so it never stays open behind the page.
    const focusIn = (event: FocusEvent) => { if (outsidePress(event.target, button.current, sheet.current)) setOpen(false); };
    document.addEventListener("pointerdown", press);
    document.addEventListener("keydown", key);
    document.addEventListener("focusin", focusIn);
    return () => { document.removeEventListener("pointerdown", press); document.removeEventListener("keydown", key); document.removeEventListener("focusin", focusIn); };
  }, [open]);

  return (
    <>
      <button ref={button} type="button" aria-haspopup="true" aria-expanded={open} aria-controls={id} aria-label={moreLabel(activeCount)} onClick={() => setOpen((value) => !value)}
        className={`flex h-10 min-w-10 flex-1 items-center justify-center gap-1.5 rounded-md border px-2 text-xs hover:border-[#4A5260] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] sm:hidden ${activeCount > 0 ? "border-[#F4D44D] text-white" : "border-[#262C35] text-[#C9CED6]"}`}>
        More
        {activeCount > 0 ? <span aria-hidden="true" className="min-w-4 rounded-sm bg-[#F4D44D] px-1 text-center text-[10px] font-semibold text-[#0B0D10]">{activeCount}</span> : null}
      </button>
      <div id={id} ref={sheet} role="group" aria-label="More actions" tabIndex={-1} onClick={(event) => { if (isActionTarget(event.target as HTMLElement)) setOpen(false); }}
        className={`${open
          ? "max-sm:fixed max-sm:inset-x-2 max-sm:bottom-[4.75rem] max-sm:z-40 max-sm:grid max-sm:max-h-[calc(100svh-5.75rem)] max-sm:grid-cols-2 max-sm:gap-2 max-sm:overflow-y-auto max-sm:rounded-lg max-sm:border max-sm:border-[#262C35] max-sm:bg-[#111418] max-sm:p-3 max-sm:shadow-2xl"
          : "max-sm:hidden"} outline-none sm:contents`}>
        <button type="button" data-more-close="" className="col-span-2 flex h-10 items-center justify-center rounded-md border border-[#262C35] text-xs text-[#C9CED6] hover:border-[#4A5260] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] sm:hidden">Close</button>
        {children}
      </div>
    </>
  );
}
