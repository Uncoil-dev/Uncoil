"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { SettingsRow } from "./settings/settings-ui";

export type EmailPrefs = { operational: boolean; product: boolean };
export type EmailKey = keyof EmailPrefs;

/** Preferences after flipping one switch; the other switch keeps its value. */
export function toggledPrefs(value: EmailPrefs, key: EmailKey): EmailPrefs {
  return { ...value, [key]: !value[key] };
}

/** Square on/off switch: yellow when on. */
export function Switch({ on, label, disabled, onToggle }: { on: boolean; label: string; disabled?: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`!relative !h-6 !w-11 shrink-0 !rounded-none border ${on ? "!border-[#F4D44D] !bg-[#F4D44D]" : "!border-[#262C35] !bg-[#111418]"} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E6E9EE]`}
    >
      <span className={`absolute top-0.5 size-4 ${on ? "left-[22px] bg-[#0B0D10]" : "left-0.5 bg-[#6B7380]"}`} />
    </button>
  );
}

const EMAILS: { key: EmailKey; title: string; text: string }[] = [
  { key: "operational", title: "Setup help", text: "Welcome, setup, first-trace and important account messages. This includes the email you get when the Free daily limit stops new data." },
  { key: "product", title: "Product updates", text: "Occasional feature and release notes." },
];

export function EmailRowsView({ prefs, loading, onChange }: { prefs: EmailPrefs; /** Until the saved choices are in, a flip would save a guess for the other switch. */ loading?: boolean; onChange: (next: EmailPrefs) => void }) {
  return EMAILS.map((row) => (
    <SettingsRow key={row.key} name={row.title} text={row.text}>
      <Switch on={prefs[row.key]} label={row.title} disabled={loading} onToggle={() => onChange(toggledPrefs(prefs, row.key))} />
    </SettingsRow>
  ));
}

/** Which emails the signed-in person gets. They follow the account, not a project. */
export function EmailRows() {
  const saved = useQuery(api.notificationPreferences.get, {});
  const save = useMutation(api.notificationPreferences.set);
  const [local, setLocal] = useState<EmailPrefs>({ operational: true, product: false });
  const prefs = saved ? { operational: saved.operational, product: saved.product } : local;
  return <EmailRowsView prefs={prefs} loading={saved === undefined} onChange={(next) => { setLocal(next); void save(next); }} />;
}
