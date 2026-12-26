"use client";

import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Copy, KeyRound, LogIn, Plus, ShieldCheck, Star, Terminal, Trash2, Zap } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { PROVIDER_PRESETS, presetFor } from "@/lib/llm-providers";
import { NO_PLAN_SIGN_IN, claudeCodeLink, connectPrompt, gradePrompt } from "@/lib/own-plan-grading";
import { UNCOIL_REGIONS } from "@/lib/regions";
import { HostedAiSettings } from "./hosted-ai-switch";
import { Button, Notice, PanelHeading, card, cleanError, eyebrow, field, label } from "./settings-kit";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";

const OPENROUTER_RESULTS: Record<string, { text: string; bad?: boolean }> = {
  connected: { text: "Signed in with OpenRouter. AI checks in this project now run on your OpenRouter account." },
  refused: { text: "OpenRouter did not hand over a key. Try signing in again.", bad: true },
  expired: { text: "The sign-in took too long or was started elsewhere. Try again.", bad: true },
  "not-ready": { text: "Key storage is not switched on for this server yet.", bad: true },
  "not-saved": { text: "Signed in, but the key could not be saved. Only project administrators can add connections, up to 10 per project. You can delete the unused key on OpenRouter.", bad: true },
  "not-default": { text: "Signed in and saved, but it is not the default yet. Press Make default to use it for AI checks.", bad: true },
};

/** The project's own model keys. AI judges and experiments use the default one instead of the shared platform key. */
export function UncoilLlmConnections({ projectId }: { projectId: string }) {
  const id = projectId as Id<"projects">;
  const { canAdmin, known } = useProjectAccess(projectId);
  const connections = useQuery(api.llmConnections.list, { projectId: id });
  const setDefault = useMutation(api.llmConnections.setDefault);
  const remove = useMutation(api.llmConnections.remove);
  const [ready, setReady] = useState<boolean | null>(null);
  const [provider, setProvider] = useState("openai");
  const [form, setForm] = useState({ label: "", baseUrl: "", defaultModel: "", apiKey: "" });
  const [busy, setBusy] = useState<string>("");
  // After an OpenRouter sign-in the server sends the person back with ?openrouter=<result>.
  const [notice, setNotice] = useState<{ text: string; bad?: boolean }>(() => (typeof window === "undefined" ? undefined : OPENROUTER_RESULTS[new URLSearchParams(window.location.search).get("openrouter") ?? ""]) ?? { text: "" });

  useEffect(() => {
    // Drop the sign-in result from the address so a reload does not show it again.
    const url = new URL(window.location.href);
    if (url.searchParams.has("openrouter")) {
      url.searchParams.delete("openrouter");
      window.history.replaceState(null, "", url);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`/api/projects/${encodeURIComponent(projectId)}/llm-connections`).then((r) => r.json()).then((body: { ready?: boolean }) => { if (alive) setReady(Boolean(body.ready)); }).catch(() => { if (alive) setReady(false); });
    return () => { alive = false; };
  }, [projectId]);

  if (connections === undefined) return <div className={`${card} p-6 ${eyebrow}`}>Loading connections…</div>;
  if (connections === null) return <div className={`${card} p-6 ${eyebrow}`}>You do not have access to this project.</div>;
  const preset = presetFor(provider)!;

  async function add() {
    setBusy("add");
    setNotice({ text: "" });
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/llm-connections`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...form, provider }) });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "The connection could not be saved.");
      setForm({ label: "", baseUrl: "", defaultModel: "", apiKey: "" });
      setNotice({ text: "Connection saved. The key is encrypted and can not be shown again." });
    } catch (error) {
      setNotice({ text: cleanError(error, "The connection could not be saved."), bad: true });
    } finally {
      setBusy("");
    }
  }

  async function test(connectionId: string) {
    setBusy(connectionId);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/llm-connections/${connectionId}/test`, { method: "POST" });
      const body = await response.json().catch(() => ({})) as { ok?: boolean; message?: string; error?: string };
      setNotice({ text: body.message ?? body.error ?? "The test did not finish.", bad: !body.ok });
    } catch {
      setNotice({ text: "The test did not finish.", bad: true });
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="uncoil-settings-panel grid gap-5">
      <HostedAiSettings projectId={projectId} />

      <section className={`${card} p-6`}>
        <PanelHeading kicker="Project settings / Providers" title="Bring your own model key.">
          Sign in with OpenRouter, or paste a key from OpenAI, Anthropic, Google, xAI Grok, OpenCode or any OpenAI-compatible service. AI judges and experiments in this project then run on your key and your bill, not ours. The default connection is the one used.
        </PanelHeading>
        {known && !canAdmin ? <RoleNote need="admin" className="mb-4" /> : null}

        {ready === false ? (
          <div className="mb-5 border border-[#F4D44D]/40 p-4 text-[12px] leading-5 text-[#F4D44D]">
            <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest"><ShieldCheck className="size-3.5" />Key storage is not switched on for this server yet</p>
            <p className="mt-2 text-[#8B93A1]">The owner sets one server value, UNCOIL_CONNECTION_KEY (32 random bytes, base64). Until then keys can not be stored, and AI judges keep using the shared key.</p>
          </div>
        ) : null}

        {connections.length === 0 ? <p className="border border-dashed border-[#262C35] p-5 text-[13px] leading-6 text-[#8B93A1]">No connections yet.{canAdmin ? " Add one below." : ""}</p> : (
          <ul className="grid gap-3">
            {connections.map((connection) => (
              <li key={connection._id} className="grid gap-4 border border-[#262C35] bg-[#0B0D10] p-4 md:grid-cols-[1fr_auto] md:items-center">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-mono text-[13px] text-[#E6E9EE]">
                    <KeyRound className="size-3.5 text-[#8B93A1]" />{connection.label}
                    {connection.isDefault ? <span className="border border-[#F4D44D] px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-[#F4D44D]">Default</span> : null}
                  </p>
                  <p className="mt-2 truncate font-mono text-[10px] text-[#8B93A1]">{presetFor(connection.provider)?.label ?? connection.provider} · {connection.baseUrl} · key ending {connection.keyLast4}{connection.defaultModel ? ` · ${connection.defaultModel}` : ""}</p>
                  <p className={`mt-1 font-mono text-[10px] ${connection.lastTestOk === undefined ? "text-[#566070]" : connection.lastTestOk ? "text-[#F4D44D]" : "text-[#ff9d9d]"}`}>
                    {connection.lastTestOk === undefined ? "Not tested yet" : `${connection.lastTestMessage ?? (connection.lastTestOk ? "Works" : "Failed")} · ${new Date(connection.lastTestedAt ?? 0).toLocaleString()}`}
                  </p>
                </div>
                {canAdmin ? <div className="flex flex-wrap gap-2">
                  <Button disabled={busy === connection._id || ready === false} onClick={() => void test(connection._id)}><Zap className="size-3.5" />{busy === connection._id ? "Testing…" : "Test"}</Button>
                  {!connection.isDefault ? <Button onClick={() => void setDefault({ projectId: id, connectionId: connection._id }).catch((error) => setNotice({ text: cleanError(error, "Could not change the default."), bad: true }))}><Star className="size-3.5" />Make default</Button> : null}
                  <Button tone="danger" aria-label={`Remove ${connection.label}`} onClick={() => { if (window.confirm(`Remove "${connection.label}"? Judges fall back to the next connection or the shared key.`)) void remove({ projectId: id, connectionId: connection._id }).catch((error) => setNotice({ text: cleanError(error, "Could not remove it."), bad: true })); }}><Trash2 className="size-3.5" /></Button>
                </div> : null}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4"><Notice text={notice.text} bad={notice.bad} /></div>
      </section>

      <OwnPlanGrading projectId={projectId} />

      {canAdmin ? <><section className={`${card} p-6`}>
        <p className={eyebrow}>Use your own AI account</p>
        <p className="mt-3 max-w-2xl text-[13px] leading-6 text-[#8B93A1]">Sign in on OpenRouter and approve. You get a key on your own OpenRouter account, with your own credit and spend limit, and it works with Claude, GPT, Gemini, Grok and hundreds of other models. You can delete it on OpenRouter at any time.</p>
        <div className="mt-4">
          {ready === false ? <Button disabled><LogIn className="size-3.5" />Sign in with OpenRouter</Button> : <a href={`/api/projects/${encodeURIComponent(projectId)}/llm-connections/openrouter/start`} className="inline-flex items-center gap-2 border border-[#F4D44D] bg-[#F4D44D] px-3 py-2 font-mono text-[10px] uppercase tracking-widest text-[#0B0D10] transition-colors hover:bg-[#fff4b5]"><LogIn className="size-3.5" />Sign in with OpenRouter</a>}
        </div>
      </section>

      <section className={`${card} p-6`}>
        <p className={eyebrow}>Or paste a key</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {PROVIDER_PRESETS.map((item) => (
            <button key={item.id} type="button" onClick={() => setProvider(item.id)} className={`border px-3 py-2 font-mono text-[10px] uppercase tracking-widest transition-colors ${provider === item.id ? "border-[#F4D44D] !bg-[#F4D44D] !text-[#0B0D10]" : "border-[#262C35] !bg-transparent !text-[#E6E9EE] hover:border-[#F4D44D]"}`}>{item.label}</button>
          ))}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <label className={label}>Name<input className={field} value={form.label} placeholder={preset.label} onChange={(event) => setForm({ ...form, label: event.target.value })} /></label>
          <label className={label}>Model for judges<input className={field} value={form.defaultModel} placeholder={preset.defaultModel || "model-name"} onChange={(event) => setForm({ ...form, defaultModel: event.target.value })} /></label>
          {preset.id === "custom" ? <label className={`${label} md:col-span-2`}>Base address<input className={field} value={form.baseUrl} placeholder="https://api.example.com/v1" onChange={(event) => setForm({ ...form, baseUrl: event.target.value })} /></label> : null}
          <label className={`${label} md:col-span-2`}>API key<input className={field} type="password" autoComplete="off" value={form.apiKey} placeholder={preset.keyHint} onChange={(event) => setForm({ ...form, apiKey: event.target.value })} /></label>
        </div>
        <p className="mt-4 max-w-2xl text-[12px] leading-5 text-[#8B93A1]">The key is locked on our server before it is stored. It is never shown again, only its last four characters. Only project administrators can add or remove connections.</p>
        <div className="mt-4"><Button tone="primary" disabled={!form.apiKey.trim() || ready === false || busy === "add"} onClick={() => void add()}><Plus className="size-3.5" />{busy === "add" ? "Saving…" : "Save connection"}</Button></div>
      </section></> : null}
    </div>
  );
}

const noChanges = () => () => {};

/** Grading AI checks with the person's own coding agent, on the Claude, ChatGPT, Grok or OpenCode plan they pay for. */
function OwnPlanGrading({ projectId }: { projectId: string }) {
  const project = useQuery(api.projects.getProjectById, { projectId: projectId as Id<"projects"> });
  const origin = useSyncExternalStore(noChanges, () => window.location.origin, () => UNCOIL_REGIONS.eu.origin);
  const [copied, setCopied] = useState("");
  const copy = async (text: string, which: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(which); window.setTimeout(() => setCopied(""), 1600); } catch { /* the text stays visible to select by hand */ }
  };
  const target = project ? { id: projectId, name: project.name, origin } : null;
  const steps = target ? [
    { id: "connect", title: "1 · Connect your agent once", prompt: connectPrompt(target), text: `Gives your agent the grading tools for ${target.name}. It asks you to approve in the browser: choose ${target.name} there. It does not turn on tracing.` },
    { id: "grade", title: "2 · Ask it to grade", prompt: gradePrompt(target), text: <>Grades the 20 newest runs of {target.name}, and the grades show up under Scores. You need at least one AI judge first: <Link href={`/dashboard/${projectId}/evaluators`} className="underline underline-offset-4 hover:text-[#F4D44D]">add one under Evaluators</Link>. If you copy the prompt, close your agent and start it again first, so it loads the new tools.</> },
  ] : [];
  return (
    <section className={`${card} p-6`}>
      <p className={eyebrow}>Use your Claude, ChatGPT, Grok or OpenCode plan</p>
      <p className="mt-3 max-w-2xl text-[13px] leading-6 text-[#8B93A1]">Let your coding agent (Claude Code, Codex, OpenCode or any agent with MCP) grade your AI checks on the plan you already pay for. Nothing is billed here, and it does not use your daily AI checks.</p>
      {project ? (
        <ol className="mt-4 grid gap-3 text-[13px] leading-6 text-[#E6E9EE]">
          {steps.map((step) => (
            <li key={step.id} className="grid min-w-0 gap-2 border border-[#262C35] bg-[#0B0D10] p-4">
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#8B93A1]">{step.title}</span>
              <p className="max-w-2xl">{step.text}</p>
              <div className="flex flex-wrap gap-2">
                <a href={claudeCodeLink(step.prompt)} className="inline-flex items-center gap-2 border border-[#F4D44D] bg-[#F4D44D] px-3 py-2 font-mono text-[10px] uppercase tracking-widest text-[#0B0D10] transition-colors hover:bg-[#fff4b5]"><Terminal className="size-3.5" />Open in Claude Code</a>
                <Button onClick={() => void copy(step.prompt, step.id)}><Copy className="size-3.5" />{copied === step.id ? "Copied" : "Copy for Codex, OpenCode or others"}</Button>
              </div>
              <details>
                <summary className="cursor-pointer text-[12px] text-[#8B93A1] hover:text-[#E6E9EE]">Read the prompt</summary>
                <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] leading-5 text-[#E6E9EE] [overflow-wrap:anywhere]">{step.prompt}</pre>
              </details>
            </li>
          ))}
        </ol>
      ) : <p className="mt-4 text-[13px] leading-6 text-[#8B93A1]">{project === undefined ? "Loading…" : "Could not load this project. Reload the page."}</p>}
      <p className="mt-4 max-w-2xl text-[12px] leading-5 text-[#566070]">{NO_PLAN_SIGN_IN}</p>
    </section>
  );
}
