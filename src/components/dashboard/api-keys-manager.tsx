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
import { ingestLimitPerMinute } from "@/lib/plan-limits";
import type { ApiKeyScope } from "../../../convex/apiKeyAccess";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";

export type NewKeyOptions = { scope: ApiKeyScope; expiresInDays?: number };

const SCOPE_CHOICES: { value: ApiKeyScope; label: string; hint: string }[] = [
  { value: "full", label: "Full access", hint: "Send runs, read data and change settings." },
  { value: "ingest", label: "Send data only", hint: "For apps in production. Cannot read your runs." },
  { value: "read", label: "Read only", hint: "For scripts and reports. Cannot send runs." },
];
const EXPIRY_CHOICES: { value?: number; label: string }[] = [
  { label: "Never" }, { value: 30, label: "30 days" }, { value: 90, label: "90 days" }, { value: 365, label: "1 year" },
];
const SCOPE_LABEL: Record<ApiKeyScope, string> = { full: "Full access", ingest: "Send data only", read: "Read only" };

/** How the key's expiry reads on the page: never, a date ahead, or expired. */
export function expiryText(expiresAt: number | null | undefined, now = Date.now()) {
  if (!expiresAt) return "Never";
  const date = new Date(expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return expiresAt <= now ? `Expired ${date}` : date;
}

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
  const resumeApiKey = useMutation(api.projects.resumeApiKey);

  const { canAdmin, known } = useProjectAccess(projectId);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [resuming, setResuming] = useState(false);

  async function handleRotate(options: NewKeyOptions) {
    if (!projectId) return;
    setRotating(true);
    setRotateError(null);
    try {
      const result = await rotateApiKey({ projectId: projectId as Id<"projects">, scope: options.scope, expiresInDays: options.expiresInDays });
      setChoosing(false);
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

  async function handleResume() {
    setResuming(true);
    setRotateError(null);
    try {
      await resumeApiKey({ projectId: projectId as Id<"projects"> });
    } catch (err) {
      console.error("Failed to turn the API key back on:", err);
      setRotateError(String(err).includes("Admin access required") ? "The key is still paused. Only a project admin can turn it back on." : "The key is still paused. Try again.");
    } finally {
      setResuming(false);
    }
  }

  async function copyKey(text: string) {
    setCopyStatus(await copyFeedbackLabel(text, "Copied"));
    setTimeout(() => setCopyStatus(null), 4000);
  }

  if (project === undefined || (project && !known)) {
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
      canAdmin={canAdmin}
      masked={maskApiKey(project)}
      createdAt={project.apiKeyCreatedAt}
      lastUsedAt={project.apiKeyLastUsedAt}
      scope={project.apiKeyScope}
      expiresAt={project.apiKeyExpiresAt}
      paused={project.apiKeyStatus === "paused"}
      pausedAt={project.apiKeyPausedAt}
      resuming={resuming}
      onResume={() => void handleResume()}
      choosing={choosing}
      onChoose={setChoosing}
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
  /** False hides making keys, which the server allows admins only. */
  canAdmin?: boolean;
  masked: string;
  createdAt?: string | number | null;
  lastUsedAt?: string | number | null;
  scope?: ApiKeyScope;
  expiresAt?: number | null;
  paused?: boolean;
  pausedAt?: number | null;
  resuming?: boolean;
  onResume?: () => void;
  choosing?: boolean;
  onChoose?: (open: boolean) => void;
  rotating: boolean;
  rotateError: string | null;
  newKey: string | null;
  copyStatus: string | null;
  onRotate: (options: NewKeyOptions) => void;
  onCopy: () => void;
}

const SAFETY_STEPS = [
  ["Keep it out of git", "Store the key in an environment variable, never in version control."],
  ["Give it less", "Use a send-only key in production apps and a read-only key for scripts, with an expiry."],
  ["A new key is instant", "The old key stops at once. Agents using it fail to send data until you update them."],
  ["Leaked? Replace it", "If a key leaks, make a new key right away."],
] as const;

/** The API keys page body: the key and its status beside a labelled scene, how to use it, and safe handling. */
export function ApiKeysView({ canAdmin = true, masked, createdAt, lastUsedAt, scope = "full", expiresAt, paused = false, pausedAt, resuming = false, onResume, choosing = false, onChoose, rotating, rotateError, newKey, copyStatus, onRotate, onCopy }: ApiKeysViewProps) {
  const status = [
    ["Created", createdAt ? formatRelativeTime(createdAt) : "Unknown"],
    ["Last used", lastUsedAt ? formatRelativeTime(lastUsedAt) : "Never"],
    ["Can do", SCOPE_LABEL[scope]],
    ["Expires", expiryText(expiresAt)],
  ] as const;
  return (
    <div className="space-y-6">
      <Panel
        title="Project key"
        hint="Lets your agents send runs to this project, or your scripts read them."
        action={!canAdmin ? undefined :
          <button type="button" onClick={() => onChoose?.(!choosing)} disabled={rotating} aria-expanded={choosing} className={adminButton}>
            <RefreshCw className="size-3" aria-hidden /> {rotating ? "Rotating..." : "New key"}
          </button>
        }
      >
        {!canAdmin ? <RoleNote need="admin" className="mb-4" /> : null}
        {paused && !newKey ? <PausedKeyNotice pausedAt={pausedAt} resuming={resuming} canAdmin={canAdmin} onResume={onResume} /> : null}
        {choosing && !newKey ? <NewKeyForm rotating={rotating} onCancel={() => onChoose?.(false)} onCreate={onRotate} /> : null}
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
                <dl className="grid grid-cols-2 gap-px border border-[#1F242C] bg-[#1F242C] sm:grid-cols-4">
                  {status.map(([label, value]) => (
                    <div key={label} className="bg-[#0E1115] px-4 py-3">
                      <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B93A1]">{label}</dt>
                      <dd className="mt-1 font-mono text-[13px] text-[#E6E9EE]">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>
          <PageScene kind="keys" height={88} className="max-lg:hidden" />
        </div>
      </Panel>

      <Panel title="Use it" hint="The SDK reads the key from the environment, so your code never holds it.">
        <pre className="overflow-x-auto border border-[#262C35] bg-[#0B0D10] p-4 font-mono text-[12px] leading-6 text-[#E6E9EE]"><span className="text-[#6B7380]"># macOS and Linux{"\n"}</span>export UNCOIL_API_KEY=uncoil_sk_live_...{"\n\n"}<span className="text-[#6B7380]"># Windows PowerShell{"\n"}</span>{'$env:UNCOIL_API_KEY="uncoil_sk_live_..."'}</pre>
      </Panel>

      <Panel title="Keep it safe">
        <ol className="grid gap-px border border-[#1F242C] bg-[#1F242C] sm:grid-cols-2 lg:grid-cols-4">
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

/** Says the key is paused, why, and how to get it back. */
function PausedKeyNotice({ pausedAt, resuming, canAdmin, onResume }: { pausedAt?: number | null; resuming: boolean; canAdmin: boolean; onResume?: () => void }) {
  return (
    <div role="status" className="mb-6 space-y-3 border border-[#FF6B6B]/50 bg-[#0B0D10] p-4">
      <p className="flex items-center gap-2 font-mono text-[11px] uppercase text-[#E6E9EE]">
        <AlertTriangle className="size-3.5 text-[#FF8A8A]" aria-hidden /> {pausedAt ? `This key was paused ${formatRelativeTime(pausedAt)}` : "This key is paused"}
      </p>
      <p className="max-w-2xl text-[13px] leading-6 text-[#8B93A1]">
        It kept sending far more than the Free plan&apos;s {ingestLimitPerMinute("free", Infinity)} calls a minute. New runs are not saved, and model calls through the Uncoil gateway are refused, until you turn it back on. Look for a loop first, or lower the sample rate. If the traffic was not yours, make a new key instead. Turning it on can take half a minute.
      </p>
      {canAdmin ? <button type="button" onClick={onResume} disabled={resuming} className={adminButtonPrimary}>{resuming ? "Turning on..." : "Turn it back on"}</button> : null}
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
      <p className="text-[13px] text-[#8B93A1]">It is shown once. If you lose it, make a new one.</p>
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

/** Picks what the replacement key may do and when it expires. Making it stops the old key at once. */
export function NewKeyForm({ rotating, onCancel, onCreate }: { rotating: boolean; onCancel: () => void; onCreate: (options: NewKeyOptions) => void }) {
  const [scope, setScope] = useState<ApiKeyScope>("full");
  const [days, setDays] = useState<number | undefined>(undefined);
  const chip = (on: boolean) => `border px-3 py-2 text-left transition-colors ${on ? "border-[#F4D44D] bg-[#F4D44D]/10" : "border-[#262C35] hover:border-[#8B93A1]"}`;
  return (
    <form className="mb-6 space-y-5 border border-[#262C35] bg-[#0B0D10] p-4" onSubmit={(e) => { e.preventDefault(); onCreate({ scope, expiresInDays: days }); }}>
      <fieldset>
        <legend className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">What can it do</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {SCOPE_CHOICES.map((c) => (
            <button key={c.value} type="button" aria-pressed={scope === c.value} onClick={() => setScope(c.value)} className={chip(scope === c.value)}>
              <span className="block font-mono text-[12px] uppercase tracking-[0.12em] text-[#E6E9EE]">{c.label}</span>
              <span className="mt-1 block text-[12px] leading-5 text-[#8B93A1]">{c.hint}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">Expires</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {EXPIRY_CHOICES.map((c) => (
            <button key={c.label} type="button" aria-pressed={days === c.value} onClick={() => setDays(c.value)} className={`${chip(days === c.value)} font-mono text-[11px] uppercase tracking-[0.12em] text-[#E6E9EE]`}>
              {c.label}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="flex items-center gap-2 text-[13px] text-[#8B93A1]">
        <AlertTriangle className="size-3.5 shrink-0 text-[#F4D44D]" aria-hidden /> Your current key stops working as soon as the new one is made.
      </p>
      <div className="flex gap-2">
        <button type="submit" disabled={rotating} className={adminButtonPrimary}>{rotating ? "Making key..." : "Make new key"}</button>
        <button type="button" onClick={onCancel} disabled={rotating} className={adminButton}>Cancel</button>
      </div>
    </form>
  );
}
