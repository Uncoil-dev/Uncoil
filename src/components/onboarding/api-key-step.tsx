"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { captureAnalytics } from "@/lib/analytics";

import { publishOnboardingDraft } from "@/components/onboarding/onboarding-draft";
import { getOneTimeApiKey, SDK_ENV_FILE_NOTE } from "@/lib/onboarding-client-state";
import { CODING_AGENT_SETUP_PATH, VOICE_SETUP_PATH, getStoredOnboardingProjectId } from "@/lib/onboarding-navigation";
import { copyText } from "@/lib/clipboard";
import { keyEnvLines } from "@/lib/quickstart-env";
import { getDeploymentRegion, getRegionKeyNote, getUncoilRegion } from "@/lib/regions";
import { useMutation } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

const API_KEY_COPIED_STORAGE_KEY = "uncoil.onboarding.apiKeyCopied";
const isPostHogConfigured = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN &&
    process.env.NEXT_PUBLIC_POSTHOG_HOST,
);

export function ApiKeyStep() {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  // Copied or downloaded, now or on an earlier visit to this page.
  const [saved, setSaved] = useState(false);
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
      setSaved(window.sessionStorage.getItem(API_KEY_COPIED_STORAGE_KEY) === "true");
      setInitialized(true);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);
  const envContent = useMemo(
    () => (apiKey ? `${keyEnvLines(apiKey, region.id, projectId ?? "").dotenv}\n` : ""),
    [apiKey, region.id, projectId],
  );

  /** The next page then starts on the steps that use this key. */
  function markSaved() {
    window.sessionStorage.setItem(API_KEY_COPIED_STORAGE_KEY, "true");
    setSaved(true);
    publishOnboardingDraft({ keyCopied: true });
  }

  /** A copy by hand, such as Ctrl+C after the browser blocked the button. Part of the key does not count. */
  function onManualCopy() {
    if (!window.getSelection()?.toString().includes(apiKey)) return;
    setCopyBlocked(false);
    setCopied(true);
    markSaved();
  }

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
    setCopied(true);
    markSaved();
  }

  function goToInstall(path = "/onboarding/install") {
    if (projectId) void updateProgress({ projectId: projectId as Id<"projects">, step: "install" });
    router.push(path);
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
    markSaved();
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
          <div onCopy={onManualCopy} className="relative border border-[#262C35] bg-[#0B0D10] p-5 pt-8 font-mono text-sm text-[#E6E9EE]">
            <span className="absolute right-3 top-3 font-mono text-[9px] uppercase tracking-[0.14em] text-[#f4d44d]">shown once</span>
            <code ref={keyRef} className="block break-all">{apiKey}</code>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={copyKey}
              className="h-11 bg-[#f4d44d] px-6 font-mono text-[12px] uppercase tracking-[0.1em] text-[#090909] shadow-[4px_4px_0_#000] transition-colors hover:bg-[#fff4b5]"
            >
              {copied ? "Copied ✓" : "Copy key"}
            </button>
            <button
              type="button"
              onClick={downloadEnv}
              className={secondary}
            >
              Download .env
            </button>
          </div>
          <p className="mt-3 font-sans text-[12px] leading-5 text-[#8B93A1]">Your browser may save the file as env.txt. Rename it to .env in your project folder.</p>
          <div className="mt-6 border border-[#1F242C] bg-[#0E1115] p-4">
            <p className="font-mono text-[12px] text-[#E6E9EE]">Using Claude Code, Cursor or Codex?</p>
            <p className="mt-1 font-sans text-[12px] leading-5 text-[#8B93A1]">You don&apos;t need to copy this key. The next page has one prompt for your coding agent. It signs you in and saves a key for you.</p>
            <button type="button" onClick={() => goToInstall(CODING_AGENT_SETUP_PATH)} className={`mt-3 ${secondary}`}>
              Use my coding agent →
            </button>
          </div>
          <div className="mt-3 border border-[#1F242C] bg-[#0E1115] p-4">
            <p className="font-mono text-[12px] text-[#E6E9EE]">Phone agents on Retell or Vapi?</p>
            <p className="mt-1 font-sans text-[12px] leading-5 text-[#8B93A1]">You don&apos;t need this key either. The next page makes one web address to paste in Retell or Vapi.</p>
            <button type="button" onClick={() => goToInstall(VOICE_SETUP_PATH)} className={`mt-3 ${secondary}`}>
              Connect Retell or Vapi →
            </button>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (!saved && !confirmSkip) { setConfirmSkip(true); return; }
                goToInstall();
              }}
              className={secondary}
            >
              {!saved && confirmSkip ? "Continue without copying →" : "Continue →"}
            </button>
          </div>
          {copyBlocked ? <p className="mt-3 font-sans text-sm text-[#f4d44d]" role="status">Your browser blocked copying. The key is selected: press Ctrl+C (or Cmd+C on a Mac).</p> : null}
          {confirmSkip && !saved ? <p className="mt-3 font-sans text-sm text-[#f4d44d]">You only see this key once. Copy it first, or continue and rotate it later from settings.</p> : null}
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
