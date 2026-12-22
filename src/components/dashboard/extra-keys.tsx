"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Pencil, Trash2 } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Panel, adminButton, adminButtonPrimary } from "@/components/dashboard/project-admin-shell";
import { cleanError, field } from "@/components/dashboard/settings-kit";
import { SCOPE_LABEL, expiryText, maskApiKey } from "@/lib/api-key-display";
import { formatRelativeTime } from "@/lib/utils";

type ExtraKey = NonNullable<FunctionReturnType<typeof api.projects.listExtraKeys>>[number];
type KeyAction = { id: Id<"projectApiKeys">; kind: "rename" | "revoke" };

/** The keys a project has beside its main one. Renders nothing for people who may not manage them. */
export function ExtraKeys({ projectId }: { projectId: Id<"projects"> }) {
  const keys = useQuery(api.projects.listExtraKeys, { projectId });
  const rename = useMutation(api.projects.renameExtraKey);
  const revoke = useMutation(api.projects.revokeExtraKey);
  return <ExtraKeysView keys={keys ?? []} onRename={(keyId, name) => rename({ keyId, name })} onRevoke={(keyId) => revoke({ keyId })} />;
}

interface ExtraKeysViewProps {
  keys: ExtraKey[];
  onRename: (id: ExtraKey["_id"], name: string) => Promise<unknown>;
  onRevoke: (id: ExtraKey["_id"]) => Promise<unknown>;
}

export function ExtraKeysView({ keys, onRename, onRevoke }: ExtraKeysViewProps) {
  const [open, setOpen] = useState<KeyAction | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function start(key: ExtraKey, kind: KeyAction["kind"]) {
    setError("");
    setName(key.name);
    setOpen({ id: key._id, kind });
  }

  async function run(action: () => Promise<unknown>, fallback: string) {
    setBusy(true);
    setError("");
    try {
      await action();
      setOpen(null);
    } catch (err) {
      setError(cleanError(err, fallback));
    } finally {
      setBusy(false);
    }
  }

  if (keys.length === 0) return null;
  return (
    <Panel title="Extra keys" hint="One for each terminal sign-in. Revoking one leaves the project key and the others working.">
      {error ? <p role="alert" className="mb-4 font-mono text-[12px] text-[#E6E9EE]">{error}</p> : null}
      <ul className="divide-y divide-[#1F242C] border border-[#1F242C]">
        {keys.map((key) => {
          const kind = open?.id === key._id ? open.kind : null;
          const facts = [
            ["Can do", SCOPE_LABEL[key.scope]],
            ["Made", `${formatRelativeTime(key.createdAt)}${key.createdByEmail ? ` by ${key.createdByEmail}` : ""}`],
            ["Last used", key.lastUsedAt ? formatRelativeTime(key.lastUsedAt) : "Never"],
            ...(key.expiresAt ? [["Expires", expiryText(key.expiresAt)]] : []),
          ];
          return (
            <li key={key._id} className="space-y-3 bg-[#0E1115] px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words text-[13px] text-[#E6E9EE]">{key.name}</p>
                  <p className="mt-1 truncate font-mono text-[12px] text-[#8B93A1]">{maskApiKey(key)}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" className={adminButton} aria-label={`Rename ${key.name}`} onClick={() => start(key, "rename")} disabled={busy}><Pencil className="size-3" aria-hidden /></button>
                  <button type="button" className={adminButton} aria-label={`Revoke ${key.name}`} onClick={() => start(key, "revoke")} disabled={busy}><Trash2 className="size-3" aria-hidden /></button>
                </div>
              </div>
              <dl className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-[11px]">
                {facts.map(([label, value]) => (
                  <div key={label} className="flex min-w-0 gap-2"><dt className="shrink-0 text-[#8B93A1]">{label}</dt><dd className="min-w-0 break-words text-[#E6E9EE]">{value}</dd></div>
                ))}
              </dl>
              {kind === "rename" ? (
                <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => onRename(key._id, name), "The key was not renamed. Try again."); }}>
                  <input autoFocus aria-label="Key name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={`${field} max-w-xs`} />
                  <button type="submit" disabled={busy || !name.trim()} className={adminButtonPrimary}>Save</button>
                  <button type="button" disabled={busy} onClick={() => setOpen(null)} className={adminButton}>Cancel</button>
                </form>
              ) : null}
              {kind === "revoke" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[13px] text-[#E6E9EE]">Anything using this key stops sending within half a minute. This cannot be undone.</p>
                  <button type="button" disabled={busy} onClick={() => void run(() => onRevoke(key._id), "The key was not revoked and still works. Try again.")} className={adminButtonPrimary}>{busy ? "Revoking..." : "Revoke key"}</button>
                  <button type="button" disabled={busy} onClick={() => setOpen(null)} className={adminButton}>Cancel</button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
