"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Panel, adminButton, adminButtonPrimary } from "@/components/dashboard/project-admin-shell";
import { Copy, Check, RefreshCw, AlertTriangle, KeyRound } from "lucide-react";
import { formatRelativeTime } from "@/lib/utils";
import { captureAnalytics } from "@/lib/analytics";
import { copyFeedbackLabel } from "@/components/dashboard/scores/copy-feedback";
import { PageScene } from "@/components/dashboard/page-scenes";
import { maskApiKey } from "@/lib/api-key-display";

const isPostHogConfigured = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN &&
    process.env.NEXT_PUBLIC_POSTHOG_HOST,
);

interface ApiKeysManagerProps {
  projectId: string;
}

export function ApiKeysManager({ projectId }: ApiKeysManagerProps) {
  const project = useQuery(
    api.projects.getProjectById, 
    projectId ? { projectId: projectId as Id<"projects"> } : "skip"
  );

  const rotateApiKey = useMutation(api.projects.rotateApiKey);

  const [newKey, setNewKey] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [rotateError, setRotateError] = useState<string | null>(null);

  async function handleRotate() {
    if (!projectId) return;
    if (!window.confirm("Rotating your API key will immediately invalidate the existing key. Any agents using the old key will fail to ingest data. Continue?")) {
      return;
    }

    setRotating(true);
    setRotateError(null);
    try {
      const result = await rotateApiKey({ projectId: projectId as Id<"projects"> });
      if (isPostHogConfigured) {
        captureAnalytics("api_key_rotated");
      }
      setNewKey(result.plaintextApiKey);
    } catch (err) {
      console.error("Failed to rotate API key:", err);
      setRotateError("The key was not rotated. Your current key still works. Try again.");
    } finally {
      setRotating(false);
    }
  }

  async function copyKey(text: string) {
    setCopyStatus(await copyFeedbackLabel(text, "Copied"));
    setTimeout(() => setCopyStatus(null), 4000);
  }

  if (project === undefined) {
    return <Skeleton className="h-52 w-full rounded-none bg-[#111418]" />;
  }

  if (!project) {
    return (
      <div className="border border-dashed border-[#262C35] py-16 text-center font-mono text-sm uppercase tracking-widest text-[#8B93A1]">
        Project not found
      </div>
    );
  }

  return (
    <ApiKeysView
      masked={maskApiKey(project)}
      createdAt={project.apiKeyCreatedAt}
      lastUsedAt={project.apiKeyLastUsedAt}
      rotating={rotating}
      rotateError={rotateError}
      newKey={newKey}
      copyStatus={copyStatus}
      onRotate={handleRotate}
      onCopy={() => newKey && void copyKey(newKey)}
    />
  );
}

interface ApiKeysViewProps {
  masked: string;
  createdAt?: string | number | null;
  lastUsedAt?: string | number | null;
  rotating: boolean;
  rotateError: string | null;
  newKey: string | null;
  copyStatus: string | null;
  onRotate: () => void;
  onCopy: () => void;
}

const SAFETY_STEPS = [
  ["Keep it out of git", "Store the key in an environment variable, never in version control."],
  ["Rotating is instant", "The old key stops at once. Agents using it fail to send data until you update them."],
  ["Leaked? Rotate", "If a key leaks, rotate it right away."],
] as const;

/** The API keys page body: the key and its status beside a labelled scene, how to use it, and safe handling. */
export function ApiKeysView({ masked, createdAt, lastUsedAt, rotating, rotateError, newKey, copyStatus, onRotate, onCopy }: ApiKeysViewProps) {
  return (
    <div className="space-y-6">
      <Panel
        title="Ingest key"
        hint="Lets your agents send runs to this project."
        action={
          <button type="button" onClick={onRotate} disabled={rotating} className={adminButton}>
            <RefreshCw className="size-3" aria-hidden /> {rotating ? "Rotating..." : "Rotate key"}
          </button>
        }
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_240px] lg:items-center">
          <div className="min-w-0">
            {rotateError ? <p role="alert" className="mb-4 font-mono text-[12px] text-[#E6E9EE]">{rotateError}</p> : null}
            {newKey ? (
              <NewKeyNotice newKey={newKey} copyStatus={copyStatus} onCopy={onCopy} />
            ) : (
              <div className="space-y-5">
                <div className="flex h-12 items-center gap-3 overflow-x-auto whitespace-nowrap border border-[#262C35] bg-[#0B0D10] px-4 font-mono text-[14px] text-[#E6E9EE]">
                  <KeyRound className="size-4 shrink-0 text-[#F4D44D]" aria-hidden />
                  {masked}
                </div>
                <dl className="grid grid-cols-2 gap-px border border-[#1F242C] bg-[#1F242C]">
                  <div className="bg-[#0E1115] px-4 py-3">
                    <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B93A1]">Created</dt>
                    <dd className="mt-1 font-mono text-[13px] text-[#E6E9EE]">{createdAt ? formatRelativeTime(createdAt) : "Unknown"}</dd>
                  </div>
                  <div className="bg-[#0E1115] px-4 py-3">
                    <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B93A1]">Last used</dt>
                    <dd className="mt-1 font-mono text-[13px] text-[#E6E9EE]">{lastUsedAt ? formatRelativeTime(lastUsedAt) : "Never"}</dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
          <PageScene kind="keys" height={88} className="max-lg:hidden" />
        </div>
      </Panel>

      <Panel title="Use it" hint="The SDK reads the key from the environment, so your code never holds it.">
        <pre className="overflow-x-auto border border-[#262C35] bg-[#0B0D10] p-4 font-mono text-[12px] leading-6 text-[#E6E9EE]"><span className="text-[#6B7380]">$ </span>export UNCOIL_API_KEY=uncoil_sk_live_...</pre>
      </Panel>

      <Panel title="Keep it safe">
        <ol className="grid gap-px border border-[#1F242C] bg-[#1F242C] sm:grid-cols-3">
          {SAFETY_STEPS.map(([title, text], i) => (
            <li key={title} className="bg-[#0E1115] p-4">
              <span className="font-mono text-[11px] text-[#F4D44D]">0{i + 1}</span>
              <h3 className="mt-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[#E6E9EE]">{title}</h3>
              <p className="mt-2 text-[13px] leading-6 text-[#8B93A1]">{text}</p>
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}

/** The one-time view of a freshly rotated key. The check mark shows only when the clipboard took the key. */
export function NewKeyNotice({ newKey, copyStatus, onCopy }: { newKey: string; copyStatus: string | null; onCopy: () => void }) {
  return (
    <div className="space-y-3 border border-[#F4D44D]/50 bg-[#0B0D10] p-4">
      <div className="flex items-center gap-2 font-mono text-[11px] uppercase text-[#E6E9EE]">
        <AlertTriangle className="size-3.5 text-[#F4D44D]" aria-hidden />
        Copy your new key now
      </div>
      <p className="text-[13px] text-[#8B93A1]">It is shown once. If you lose it, rotate again.</p>
      <div className="flex items-center gap-2">
        <div className="flex h-10 min-w-0 flex-1 items-center overflow-x-auto whitespace-nowrap border border-[#262C35] bg-[#0E1115] px-3 font-mono text-[13px] text-[#E6E9EE]">
          {newKey}
        </div>
        <button type="button" onClick={onCopy} className={`${adminButtonPrimary} h-10 w-12`} aria-label="Copy key">
          {copyStatus === "Copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
        </button>
      </div>
      <p role="status" className="min-h-5 font-mono text-[11px] text-[#8B93A1]">{copyStatus}</p>
    </div>
  );
}
