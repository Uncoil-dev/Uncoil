"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Button, Notice, card, cleanError, eyebrow, field, label } from "./settings-kit";

/**
 * Where "Send to endpoint" on a run posts to. The saved address and secret are never shown again: the panel only
 * says which host is set and whether messages are signed, and a new value replaces the old one.
 */
export function RunEndpointPanel({ projectId }: { projectId: string }) {
  const settings = useQuery(api.runWebhook.getSettings, { projectId: projectId as Id<"projects"> });
  const save = useMutation(api.runWebhook.save);
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);

  async function run(next: { url?: string; secret?: string }, done: string) {
    setBusy(true);
    setNotice(null);
    try {
      await save({ projectId: projectId as Id<"projects">, ...next });
      setUrl("");
      setSecret("");
      setNotice({ text: done });
    } catch (error) {
      setNotice({ text: cleanError(error, "Could not save the endpoint."), bad: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="run-endpoint" aria-labelledby="run-endpoint-title" className={`mt-10 space-y-4 p-5 ${card}`}>
      <div>
        <p className={eyebrow}>Export</p>
        <h3 id="run-endpoint-title" className="mt-1 font-mono text-[13px] uppercase tracking-widest text-[#E6E9EE]">Send runs to your endpoint</h3>
        <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#8B93A1]">
          The Send to endpoint button on a run posts it here as JSON. Emails and keys are scrubbed first using your redaction rules, and anything that looks like a secret is left out.
        </p>
      </div>
      {settings?.configured ? (
        <p className="font-mono text-[11px] text-[#C9CED6]">
          Sending to <span className="text-[#F4D44D]">{settings.host}</span> · {settings.signed ? "signed" : "not signed"}
        </p>
      ) : null}
      <label className={label}>
        Endpoint address
        <input type="password" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={settings?.configured ? "Paste a new address to replace it" : "https://example.com/uncoil-runs"} className={field} />
      </label>
      <label className={label}>
        Signing secret (optional)
        <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="16 or more characters" className={field} />
      </label>
      <p className="text-[11px] leading-5 text-[#6B7380]">With a secret, each post carries an X-Uncoil-Signature header so your server can check it came from Uncoil. It must be a public https address.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button tone="primary" disabled={busy || !url.trim()} onClick={() => void run({ url: url.trim(), secret: secret.trim() || undefined }, "Endpoint saved.")}>Save endpoint</Button>
        {settings?.configured ? <Button tone="danger" disabled={busy} onClick={() => void run({ url: "" }, "Endpoint removed.")}>Remove</Button> : null}
      </div>
      {notice ? <Notice text={notice.text} bad={notice.bad} /> : null}
    </section>
  );
}
