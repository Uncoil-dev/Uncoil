"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { captureAnalytics } from "@/lib/analytics";

import { publishOnboardingDraft } from "@/components/onboarding/onboarding-draft";
import { getOneTimeApiKey, SDK_ENV_FILE_NOTE } from "@/lib/onboarding-client-state";
import { getStoredOnboardingProjectId } from "@/lib/onboarding-navigation";
import { copyText } from "@/lib/clipboard";
import { getDeploymentRegion, getRegionKeyNote, getUncoilRegion } from "@/lib/regions";
import { useMutation } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

const API_KEY_COPIED_STORAGE_KEY = "uncoil.onboarding.apiKeyCopied";
const isPostHogConfigured = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN &&
    process.env.NEXT_PUBLIC_POSTHOG_HOST,
);

/** A prompt with the key inside, for people who let Claude Code, Cursor or Codex add the SDK to their agent. */
export function codingAgentPrompt(apiKey: string, region: string) {
  return [
    "Add Uncoil tracing to the AI agent in this repo.",
    "Install the SDK (pip install uncoil-sdk, or npm install @uncoil.dev/sdk for TypeScript).",
    `Put UNCOIL_API_KEY=${apiKey} and UNCOIL_REGION=${region} in the .env file, never in code, and keep .env out of git.`,
    "Call uncoil.init() in Python, or init() from @uncoil.dev/sdk in TypeScript, once at startup before the model client is created.",
    "Put uncoil.trace_agent (Python) or traceAgent (TypeScript) on the function that runs the agent, and observe with type \"tool\" on each tool, so one agent run shows up as one run with its tools.",
    "Frameworks differ. Vercel AI SDK: follow https://www.uncoil.dev/integrations/vercel-ai-sdk instead. LangChain or LangGraph in Python: init() is enough on its own. LangGraph in TypeScript: use its handler alone. Leave out init(), or each call counts twice. The handler and other frameworks: https://www.uncoil.dev/docs/provider-integrations",
    "Then run the agent once. Guide: https://www.uncoil.dev/docs/quickstart",
  ].join("\n");
}

export function ApiKeyStep() {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [promptCopied, setPromptCopied] = useState(false);
  const [copyBlocked, setCopyBlocked] = useState(false);
  const keyRef = useRef<HTMLElement>(null);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [initialized, setInitialized] = useState(false);
  const region = getUncoilRegion(getDeploymentRegion());
  const updateProgress = useMutation(api.projects.updateOnboardingProgress);
  const projectId = typeof window !== "undefined" ? window.sessionStorage.getItem("uncoil.onboarding.projectId") : null;
  useEffect(() => {
    const id = window.setTimeout(() => {
      setApiKey(getOneTimeApiKey());
      setInitialized(true);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);
  const envContent = useMemo(
    () => (apiKey ? `UNCOIL_API_KEY=${apiKey}\nUNCOIL_REGION=${region.id}\n` : ""),
    [apiKey, region.id],
  );

  async function copyKey() {
    if (!apiKey) return;
    if (!(await copyText(apiKey))) {
      // Blocked clipboard: select the key so a keyboard copy works, and never mark it copied.
      const key = keyRef.current;
      const selection = window.getSelection();
      if (key && selection) {
        selection.selectAllChildren(key);
      }
      setCopyBlocked(true);
      return;
    }
    setCopyBlocked(false);
    if (isPostHogConfigured) {
      captureAnalytics("api_key_copied", { issuance_flow: "onboarding" });
    }
    window.sessionStorage.setItem(API_KEY_COPIED_STORAGE_KEY, "true");
    setCopied(true);
    publishOnboardingDraft({ keyCopied: true });
  }

  async function copyPrompt() {
    if (!apiKey || !(await copyText(codingAgentPrompt(apiKey, region.id)))) return;
    window.sessionStorage.setItem(API_KEY_COPIED_STORAGE_KEY, "true");
    setCopied(true);
    setPromptCopied(true);
    publishOnboardingDraft({ keyCopied: true });
  }

  function downloadEnv() {
    if (!apiKey) return;
    const blob = new Blob([envContent], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = ".env";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const guidance = (
    <p className="mt-6 border-t border-[#1F242C] pt-4 font-sans text-[12px] leading-5 text-[#8B93A1]">
      It works like a password for your agent, and you only see it once. Keep it in your .env file or secrets manager, never in code. {SDK_ENV_FILE_NOTE} {getRegionKeyNote(region)}
    </p>
  );
  const secondary = "h-11 border border-[#262C35] px-5 font-mono text-[12px] uppercase tracking-[0.1em] text-[#E6E9EE] transition-colors hover:border-[#f4d44d]";
  return (
    <div>
      {!initialized ? (
        <div className="border border-[#1F242C] bg-[#0E1115] p-4 text-sm text-[#8B93A1]">
          Loading your one-time API key...
        </div>
      ) : apiKey ? (
        <>
          <div className="relative border border-[#262C35] bg-[#0B0D10] p-5 pt-8 font-mono text-sm text-[#E6E9EE]">
            <span className="absolute right-3 top-3 font-mono text-[9px] uppercase tracking-[0.14em] text-[#f4d44d]">shown once</span>
            <code ref={keyRef} className="block break-all">{apiKey}</code>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={copyKey}
              className="h-11 bg-[#f4d44d] px-6 font-mono text-[12px] uppercase tracking-[0.1em] text-[#090909] shadow-[4px_4px_0_#000] transition-colors hover:bg-[#fff4b5]"
            >
              {copied && !promptCopied ? "Copied ✓" : "Copy key"}
            </button>
            <button
              type="button"
              onClick={downloadEnv}
              className={secondary}
            >
              Download .env
            </button>
          </div>
          <div className="mt-6 border border-[#1F242C] bg-[#0E1115] p-4">
            <p className="font-mono text-[12px] text-[#E6E9EE]">Using Claude Code, Cursor or Codex?</p>
            <p className="mt-1 font-sans text-[12px] leading-5 text-[#8B93A1]">Copy one prompt with your key inside and paste it into your coding agent. It adds Uncoil and runs your agent once.</p>
            <button type="button" onClick={() => void copyPrompt()} className={`mt-3 ${secondary}`}>
              {promptCopied ? "Prompt copied ✓" : "Copy prompt for my coding agent"}
            </button>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (!copied && !confirmSkip) { setConfirmSkip(true); return; }
                if (projectId) void updateProgress({ projectId: projectId as Id<"projects">, step: "install" });
                router.push("/onboarding/install");
              }}
              className={secondary}
            >
              {!copied && confirmSkip ? "Continue without copying →" : "Continue →"}
            </button>
          </div>
          {copyBlocked ? <p className="mt-3 font-sans text-sm text-[#f4d44d]" role="status">Your browser blocked copying. The key is selected: press Ctrl+C (or Cmd+C on a Mac).</p> : null}
          {confirmSkip && !copied ? <p className="mt-3 font-sans text-sm text-[#f4d44d]">You only see this key once. Copy it first, or continue and rotate it later from settings.</p> : null}
        </>
      ) : (
        <KeyGonePanel projectId={getStoredOnboardingProjectId() || null} />
      )}
      {apiKey ? guidance : null}
    </div>
  );
}

const PANEL_BUTTON = "inline-flex h-11 items-center px-5 font-mono text-[12px] uppercase tracking-[0.1em] transition-colors";

/**
 * Shown when the one-time key is no longer in this tab, for example after a reload. When the
 * project already exists the person carries on to step 3, which offers a new key, instead of
 * being sent back to make another project.
 */
export function KeyGonePanel({ projectId }: { projectId: string | null }) {
  return (
    <div className="border border-[#1F242C] bg-[#0E1115] p-4">
      <div className="text-sm text-[#f4d44d]">This key is no longer shown.</div>
      <p className="mt-3 font-sans text-sm leading-6 text-[#8B93A1]">
        {projectId
          ? "Keys are shown once. If you saved it, carry on. If not, the next step lets you make a new one."
          : "Keys are shown once. Create a project to get a new one."}
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        {projectId ? (
          <Link href="/onboarding/install" className={`${PANEL_BUTTON} bg-[#f4d44d] !text-[#090909] hover:bg-[#fff4b5]`}>Continue →</Link>
        ) : null}
        <Link href="/onboarding/project" className={projectId ? `${PANEL_BUTTON} border border-[#262C35] text-[#E6E9EE] hover:border-[#f4d44d]` : `${PANEL_BUTTON} bg-[#f4d44d] !text-[#090909] hover:bg-[#fff4b5]`}>
          Back to project creation
        </Link>
      </div>
    </div>
  );
}
