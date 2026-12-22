"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatRelativeTime } from "@/lib/utils";
import { Button, Notice, cleanError } from "./settings-kit";

export type LeavingMember = { memberId: string; userId: string; name: string };
type KeyId = Id<"projectApiKeys">;
/** Undefined while loading, null when the server would not say. */
type MemberKeys = FunctionReturnType<typeof api.projects.listMemberKeys> | undefined;

type Props = {
  member: LeavingMember;
  organization: { id: string; name: string };
  /** Takes the person out of the workspace. Returns what went wrong, or null. */
  remove: () => Promise<string | null>;
  onClose: () => void;
  /** The person is out. The message says what happened to their keys. */
  onDone: (message: string) => void;
};

/** Asks before removing someone, and which of the API keys they made should stop working. */
export function RemoveMemberDialog({ member, organization, remove, onClose, onDone }: Props) {
  const keys = useQuery(api.projects.listMemberKeys, { organizationId: organization.id, userId: member.userId });
  const revokeKeys = useMutation(api.projects.revokeMemberKeys);
  const [kept, setKept] = useState<ReadonlySet<KeyId>>(new Set());
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const picked = (keys ?? []).filter((key) => !kept.has(key._id)).map((key) => key._id);

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      // The person goes first: once they are out they cannot sign in a terminal for one more key.
      if (!removed) {
        const problem = await remove();
        if (problem) return setError(problem);
        setRemoved(true);
      }
      const count = picked.length ? await revokeKeys({ organizationId: organization.id, userId: member.userId, keyIds: picked }) : 0;
      onDone(removedMessage(member.name, count, (keys?.length ?? 0) - picked.length));
    } catch (err) {
      setError(cleanError(err, `${member.name} was removed, but their keys still work. Try again.`));
    } finally {
      setBusy(false);
    }
  }

  function toggle(id: KeyId) {
    const next = new Set(kept);
    if (!next.delete(id)) next.add(id);
    setKept(next);
  }

  const close = () => (removed ? onDone(removedMessage(member.name, 0, keys?.length ?? 0)) : onClose());

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <DialogContent className="max-h-[calc(100svh-2rem)] gap-0 overflow-y-auto border-[#262C35] bg-[#0B0D10] p-0 text-[#E6E9EE] sm:max-w-lg [&_[data-slot=dialog-close]]:text-[#8B93A1]">
        <div className="border-b border-[#1F242C] px-5 py-4 pr-12">
          <DialogTitle className="break-words text-[16px] text-[#E6E9EE]">{removed ? `${member.name} was removed from ${organization.name}` : `Remove ${member.name} from ${organization.name}?`}</DialogTitle>
          <DialogDescription className="mt-1 text-[13px] text-[#8B93A1]">{removed ? "Choose what happens to their keys." : "They lose access right away."}</DialogDescription>
        </div>
        <div className="space-y-4 px-5 py-4">
          <MemberKeyChoices keys={keys} kept={kept} disabled={busy} onToggle={toggle} />
          <Notice text={error} bad />
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-[#1F242C] px-5 py-4">
          <Button onClick={close} disabled={busy}>{removed ? "Keep the keys" : "Cancel"}</Button>
          <Button tone="danger" onClick={() => void confirm()} disabled={busy || keys === undefined}>{confirmLabel(picked.length, removed, busy)}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function removedMessage(name: string, revoked: number, left: number) {
  const gone = revoked ? ` ${revoked} ${revoked === 1 ? "key was" : "keys were"} revoked and will stop working within half a minute.` : "";
  const working = left ? ` ${left} ${left === 1 ? "key they made still works" : "keys they made still work"}.` : "";
  return `${name} was removed.${gone}${working}`;
}

export function confirmLabel(picked: number, removed: boolean, busy: boolean) {
  if (busy) return "Working...";
  const revoke = picked ? `revoke ${picked} ${picked === 1 ? "key" : "keys"}` : "";
  if (removed) return revoke ? `R${revoke.slice(1)}` : "Done";
  return revoke ? `Remove and ${revoke}` : "Remove";
}

/** The keys the person made, each ticked to be revoked unless it is in `kept`. */
export function MemberKeyChoices({ keys, kept, disabled, onToggle }: { keys: MemberKeys; kept: ReadonlySet<KeyId>; disabled: boolean; onToggle: (id: KeyId) => void }) {
  const shared = "They may still have the main key of a project they created or connected. If so, make a new one on that project's API keys page.";
  if (keys === undefined) return <p role="status" className="text-[13px] text-[#8B93A1]">Checking which API keys they made...</p>;
  if (keys === null) return <p className="text-[13px] leading-6 text-[#8B93A1]">We could not check which API keys they made. Look on each project&apos;s API keys page after removing them.</p>;
  if (keys.length === 0) return <p className="text-[13px] leading-6 text-[#8B93A1]">No extra keys to revoke. {shared}</p>;
  return (
    <>
      <fieldset disabled={disabled}>
        <legend className="text-[13px] text-[#E6E9EE]">Revoke the extra API keys they made</legend>
        <div className="mt-3 divide-y divide-[#1F242C] border border-[#1F242C]">
          {keys.map((key) => (
            <label key={key._id} className="flex cursor-pointer items-start gap-3 bg-[#0E1115] px-3 py-2.5 has-focus-visible:outline-2 has-focus-visible:outline-[#F4D44D]">
              <input type="checkbox" checked={!kept.has(key._id)} onChange={() => onToggle(key._id)} className="mt-0.5 size-4 shrink-0 accent-[#F4D44D]" />
              <span className="min-w-0">
                <span className="block break-words text-[13px] text-[#E6E9EE]">{key.name}</span>
                <span className="mt-0.5 block break-words font-mono text-[11px] text-[#8B93A1]">{key.projectName}, ending {key.last4}, {key.lastUsedAt ? `last used ${formatRelativeTime(key.lastUsedAt)}` : "never used"}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-[13px] leading-6 text-[#8B93A1]">Apps that use a revoked key stop recording. Untick a key to keep it working. {shared}</p>
    </>
  );
}
