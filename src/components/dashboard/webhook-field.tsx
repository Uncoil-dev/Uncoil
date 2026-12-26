"use client";

import { Send } from "lucide-react";
import { Button, field, label as labelClass } from "./settings-kit";

/** What a form does to a saved address: leave it alone (undefined), remove it (null) or replace it with a new one. */
export type WebhookChange = string | null | undefined;

/** The part of a project update for one address. An untouched address is left out, so saving never overwrites it. */
export function webhookUpdate<K extends string>(key: K, change: WebhookChange): Partial<Record<K, string>> {
  if (change === undefined || change?.trim() === "") return {};
  return { [key]: change?.trim() ?? "" } as Record<K, string>;
}

/** A saved alert address. It is only ever shown masked: people can replace it, remove it or send a test, not read it. */
export function WebhookField({ name, saved, change, onChange, placeholder, onTest, testing = false }: {
  name: string;
  /** The masked address, or null when none is saved. */
  saved: string | null;
  change: WebhookChange;
  onChange: (change: WebhookChange) => void;
  placeholder: string;
  onTest: () => void;
  testing?: boolean;
}) {
  return (
    <div className="space-y-2">
      {saved ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[12px] text-[#E6E9EE]">
          <span aria-hidden className={`size-2 ${change === undefined ? "bg-[#5BE3A0]" : "bg-[#6B7380]"}`} />
          <span className={`min-w-0 break-all ${change === undefined ? "" : "text-[#6B7380] line-through"}`}>{saved}</span>
          <button type="button" aria-label={change === undefined ? `Remove the ${name} address` : `Keep the saved ${name} address`} onClick={() => onChange(change === undefined ? null : undefined)} className="!h-auto border-0 !bg-transparent !p-0 text-[11px] !text-[#8B93A1] underline underline-offset-4 hover:!text-[#E6E9EE]">
            {change === undefined ? "Remove" : "Keep it"}
          </button>
          {change !== undefined ? <span className="text-[11px] text-[#8B93A1]">{change === null ? "Removed when you save" : "Replaced when you save"}</span> : null}
        </p>
      ) : null}
      <label className={labelClass}>
        {name} webhook URL
        <input value={change ?? ""} onChange={(event) => onChange(event.target.value.trim() || undefined)} autoComplete="off" placeholder={saved ? "Paste a new address to replace it" : placeholder} className={field} />
      </label>
      <Button onClick={onTest} disabled={testing || !saved || change !== undefined} title={saved && change === undefined ? undefined : "Save the address first"}>
        <Send className="size-3" />
        {testing ? "Sending..." : "Send test alert"}
      </Button>
    </div>
  );
}
