"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { captureAnalytics } from "@/lib/analytics";

import { SetupPanel } from "@/components/onboarding/setup-page";
import { publishOnboardingDraft } from "@/components/onboarding/onboarding-draft";
import { getOneTimeApiKey, SDK_ENV_FILE_NOTE } from "@/lib/onboarding-client-state";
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

export function ApiKeyStep() {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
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
    <SetupPanel title="About this key" className="self-start">
      <p className="font-sans text-[13px] leading-5 text-[#B8BEC9]">
        It works like a password for your agent, and you only see it once. Copy it now and keep it in your .env file or secrets manager, never in code. {SDK_ENV_FILE_NOTE} {getRegionKeyNote(region)}
      </p>
      {apiKey ? <pre className="mt-4 overflow-x-auto border border-[#1F242C] bg-[#0B0D10] p-3 font-mono text-[11px] leading-5 text-[#8B93A1]">{`UNCOIL_API_KEY=${apiKey.slice(0, 18)}...\nUNCOIL_REGION=${region.id}`}</pre> : null}
    </SetupPanel>
  );
  const secondary = "h-11 border border-[#262C35] px-5 font-mono text-[12px] uppercase tracking-[0.1em] text-[#E6E9EE] transition-colors hover:border-[#f4d44d]";
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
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
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={copyKey}
              className="h-11 bg-[#f4d44d] px-6 font-mono text-[12px] uppercase tracking-[0.1em] text-[#090909] transition-colors hover:bg-[#fff4b5]"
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
        <div className="border border-[#1F242C] bg-[#0E1115] p-4">
          <div className="text-sm text-[#f4d44d]">
            API key is no longer available.
          </div>
          <p className="mt-3 font-sans text-sm leading-6 text-[#8B93A1]">
            API keys are shown once. Rotate key from settings or create a new
            project.
          </p>
          <button
            type="button"
            onClick={() => router.push("/onboarding/project")}
            className="mt-5 h-11 bg-[#f4d44d] px-5 font-mono text-[12px] uppercase tracking-[0.1em] text-[#090909] transition-colors hover:bg-[#fff4b5]"
          >
            Back to project creation
          </button>
        </div>
      )}
      </div>
      {guidance}
    </div>
  );
}
