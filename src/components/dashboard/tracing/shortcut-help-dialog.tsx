"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { shortcutsForPage, type ShortcutPage } from "./shortcut-help";

export function ShortcutHelpDialog({ page, open, onOpenChange }: { page: ShortcutPage; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Shortcuts are off while you type in a field.</DialogDescription>
        </DialogHeader>
        <dl className="grid gap-2">
          {shortcutsForPage(page).map((entry) => (
            <div key={entry.label} className="flex items-center justify-between gap-4">
              <dt>{entry.label}</dt>
              <dd className="flex gap-1">
                {entry.keys.map((key) => (
                  <kbd key={key} className="border border-border px-1.5 py-0.5 font-mono text-xs">{key}</kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
