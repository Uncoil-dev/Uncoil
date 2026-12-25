"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Button, Notice, cleanError } from "./settings-kit";

/** The server lists at most this many links; "Unshare all" turns off the rest too. */
const LIST_LIMIT = 100;

/** Every live public share link in the project, with a two-step "Unshare all". */
export function SharedLinksPanel({ projectId }: { projectId: string }) {
  const id = projectId as Id<"projects">;
  const canManage = useQuery(api.sharedTraces.canManage, { projectId: id });
  const links = useQuery(api.sharedTraces.listForProject, { projectId: id });
  const revokeAll = useMutation(api.sharedTraces.revokeAll);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  const [bad, setBad] = useState(false);

  async function unshareAll() {
    try {
      const { count } = await revokeAll({ projectId: id });
      setBad(false);
      setMessage(`Turned off ${count} link${count === 1 ? "" : "s"}.`);
    } catch (err) {
      setBad(true);
      setMessage(cleanError(err, "Could not turn the links off. Try again."));
    }
    setConfirming(false);
  }

  if (links === undefined || canManage === undefined) return null;
  if (!canManage) return <p className="text-[12px] text-[#8B93A1]">Your role can&apos;t see or create public share links.</p>;
  const capped = links.length >= LIST_LIMIT;
  return (
    <div className="space-y-3">
      <p className="font-mono text-[11px] uppercase text-[#E6E9EE]">Public share links ({links.length}{capped ? "+" : ""})</p>
      {links.length === 0 ? <p className="text-[12px] text-[#8B93A1]">No run is shared right now.</p> : (
        <ul className="divide-y divide-[#262C35] border border-[#262C35]">
          {links.map((link) => (
            <li key={link.token} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-mono text-[11px] text-[#C9CED6]">
              <span className="truncate">{link.runId}</span>
              <span className="text-[#8B93A1]">
                {link.expiresAt ? `expires ${new Date(link.expiresAt).toLocaleDateString()}` : "never expires"}
                {link.hideContent ? " · inputs hidden" : ""}{link.hideCost ? " · cost hidden" : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      {links.length > 0 ? (
        confirming ? (
          <div className="flex flex-wrap gap-2">
            <Button tone="danger" onClick={() => void unshareAll()}>Yes, turn off {capped ? "all" : links.length}</Button>
            <Button onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
        ) : <Button tone="danger" onClick={() => setConfirming(true)}>Unshare all</Button>
      ) : null}
      <Notice text={message} bad={bad} />
    </div>
  );
}
