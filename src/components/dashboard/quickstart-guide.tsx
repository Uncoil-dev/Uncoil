"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, BookOpen, Check, Copy, ExternalLink } from "lucide-react";

import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { copyText } from "@/lib/clipboard";
import { agentLinks, buildAgentPrompt } from "@/lib/quickstart-agent-prompt";
import { keyEnvLines } from "@/lib/quickstart-env";
import { GATEWAY_PROVIDERS, GATEWAY_PROVIDER_LABELS, gatewaySnippet, type GatewayProviderId } from "@/lib/gateway-setup";
import { scoreSnippet } from "@/lib/score-snippets";
import { getDeploymentRegion, getUncoilRegion } from "@/lib/regions";
import { latestAgentRun } from "@/lib/onboarding-runs";

type Lang = "python" | "typescript";

type StepId = "method" | "gateway" | "prompt" | "install" | "instrument" | "key" | "verify";

const STEP_INFO: Record<StepId, { label: string; title: string; hint: string }> = {
  method: { label: "Start", title: "How do you want to connect?", hint: "Both take about two minutes. Pick what suits you." },
  gateway: { label: "Change one line", title: "Point your AI client at Uncoil", hint: "Change the base URL and add one header. Every call it makes is recorded with its model, tokens and cost." },
  prompt: { label: "Paste", title: "Paste this into your coding agent", hint: "Claude Code, Cursor or Codex will install, wire up and send the first trace." },
  install: { label: "Install", title: "Install the library", hint: "One package, no config files." },
  instrument: { label: "Instrument", title: "Instrument your agent", hint: "Put this at the top of your agent's main file. Every model call it makes is then recorded." },
  key: { label: "Add your key", title: "Add your key", hint: "Put it in your agent's environment. It is shown in full only once, at creation." },
  verify: { label: "First trace", title: "Run your agent once", hint: "Start your agent. This page updates by itself when the trace lands." },
};

const BARS = [
  { name: "your-agent", left: 0, width: 100 },
  { name: "llm.chat", left: 3, width: 34 },
  { name: "tool.call", left: 40, width: 18 },
  { name: "llm.chat", left: 60, width: 38 },
] as const;

export const SNIPPETS: Record<Lang, { install: string; doctor: string; code: string; file: string }> = {
  python: {
    install: "pip install uncoil-sdk",
    doctor: "uncoil doctor",
    file: "agent.py",
    code: `import uncoil

uncoil.init()  # reads UNCOIL_API_KEY, traces OpenAI, Anthropic and LangChain

# Your agent code stays as it is. Run it once to send your first trace.
# To record your own steps instead: https://www.uncoil.dev/docs/python`,
  },
  typescript: {
    install: "npm install @uncoil.dev/sdk",
    doctor: "npx @uncoil.dev/sdk doctor",
    file: "agent.ts",
    code: `import { init } from "@uncoil.dev/sdk";

const tracing = init(); // reads UNCOIL_API_KEY, traces OpenAI and Anthropic

async function main() {
  await tracing.ready; // once, before the first model call
  // Your agent code, as it is today.
}

main(); // run it once to send your first trace
// To record your own steps instead: https://www.uncoil.dev/docs/quickstart`,
  },
};

const NO_KEY_HINT = "Your full key was shown only once, when it was made. Create a new key, then put it in your agent's environment.";

/** Agent setup has no key step: the agent's `login` makes the project a new key, so a key copied here would stop working. */
export function quickstartSteps(mode: "gateway" | "agent" | "manual"): StepId[] {
  if (mode === "gateway") return ["method", "gateway", "verify"];
  return mode === "agent" ? ["method", "prompt", "verify"] : ["method", "install", "instrument", "key", "verify"];
}

/** Copies text; resolves to the id on success and null when the browser blocks the clipboard. */
export async function copyOutcome(id: string, text: string) {
  return (await copyText(text)) ? id : null;
}

function useCopy() {
  const [done, setDone] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy(id: string, text: string) {
    const ok = await copyOutcome(id, text);
    setDone(ok);
    setFailed(ok ? null : id);
    window.clearTimeout(timer.current);
    if (ok) timer.current = window.setTimeout(() => setDone(null), 1800);
  }
  return { done, failed, copy };
}

/** Where the last setup step leads: the run that just arrived, or the tracing list while waiting. */
export function lastStepHref(projectId: string, runId?: string) {
  return runId ? `/dashboard/${projectId}/tracing/${encodeURIComponent(runId)}` : `/dashboard/${projectId}/tracing`;
}

/** The setup guide as a full page body: a step rail, the current step, and a side column for status and help. */
export function QuickstartGuide({ projectId, apiKey, aside }: { projectId: string; apiKey?: string; aside?: React.ReactNode }) {
  const reduce = useReducedMotion();
  const region = getUncoilRegion(getDeploymentRegion());
  const project = useQuery(api.projects.getProjectById, projectId ? { projectId: projectId as Id<"projects"> } : "skip");
  const runs = useQuery(api.agentRuns.listByProject, projectId ? { projectId: projectId as Id<"projects"> } : "skip");
  const firstRun = useMemo(() => latestAgentRun(runs ?? []), [runs]);
  const arrived = Boolean(firstRun);

  const updateProgress = useMutation(api.projects.updateOnboardingProgress);
  const [pickedLang, setPickedLang] = useState<Lang | null>(null);
  const lang: Lang = pickedLang ?? project?.onboardingSdk ?? "python";
  const [mode, setMode] = useState<"gateway" | "agent" | "manual">("gateway");
  const [provider, setProvider] = useState<GatewayProviderId>("openai");
  const [step, setStep] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const { done, failed, copy } = useCopy();
  const snippet = SNIPPETS[lang];

  const steps = quickstartSteps(mode);
  const current = steps[Math.min(step, steps.length - 1)];
  const info = STEP_INFO[current];
  const isLast = step >= steps.length - 1;

  useEffect(() => {
    if (arrived || current !== "verify") return;
    const id = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(id);
  }, [arrived, current]);

  const shownEnv = keyEnvLines(`${project?.apiKeyPrefix || `uncoil_sk_live_${region.id}_`}••••••••${project?.apiKeyLast4 || "••••"}`, region.id);
  const copyEnv = keyEnvLines(apiKey || "YOUR_API_KEY", region.id);
  const gatewayCode = (key: string) => gatewaySnippet(provider, lang === "python" ? "py" : "ts", region.origin, key);
  const agentPrompt = buildAgentPrompt({ lang, region: region.id, projectId });
  function pickLang(value: Lang) {
    setPickedLang(value);
    if (projectId) void updateProgress({ projectId: projectId as Id<"projects">, sdk: value }).catch(() => undefined);
  }
  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");

  return (
    <div className="w-full">
      <div className="grid gap-8 lg:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[200px_minmax(0,1fr)_360px]">
        <ol className="flex gap-1.5 lg:flex-col" aria-label="Guide steps">
          {steps.map((id, i) => (
            <li key={id} className="min-w-0 flex-1 lg:flex-none">
              <button type="button" onClick={() => setStep(i)} aria-label={`Step ${i + 1}: ${STEP_INFO[id].label}`} aria-current={i === step ? "step" : undefined} className={`group flex w-full flex-col gap-2 border-t-2 pt-2 text-left lg:flex-row lg:items-center lg:gap-3 lg:border-l-2 lg:border-t-0 lg:py-2 lg:pl-3 lg:pt-2 ${i === step ? "border-[#f4d44d]" : i < step || arrived ? "border-[#5BE3A0]/60" : "border-[#262C35]"}`}>
                <span className={`font-mono text-[11px] ${i === step ? "text-[#f4d44d]" : "text-[#6B7380]"}`}>{String(i + 1).padStart(2, "0")}</span>
                <span className={`hidden font-mono text-[11px] uppercase tracking-[0.12em] sm:block ${i === step ? "text-[#E6E9EE]" : "text-[#8B93A1] group-hover:text-[#E6E9EE]"}`}>{STEP_INFO[id].label}</span>
              </button>
            </li>
          ))}
        </ol>

        <motion.section key={`${current}-${mode}`} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24 }} className="min-w-0 lg:min-h-[420px]">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.18em] text-[#8B93A1]">
            <span>{`Part ${Math.min(step + 1, steps.length)} of ${steps.length} · ${info.label}`}</span>
            <span>{arrived ? "Connected" : "About 2 minutes"}</span>
          </div>
          <h2 className="mt-3 font-sans text-xl font-semibold leading-tight text-[#E6E9EE]">{info.title}</h2>
          <p className="mt-2 max-w-[60ch] font-sans text-[13px] leading-5 text-[#8B93A1]">{current === "key" && !apiKey ? NO_KEY_HINT : info.hint}</p>

          <div className="mt-6">
            {current === "method" ? (
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-3">
                  {([["gateway", "Change one line", "Point your OpenAI or Anthropic client at Uncoil. No install."], ["agent", "Use my coding agent", "One paste. Fastest for new projects."], ["manual", "Do it step by step", "Install, add code, add key."]] as const).map(([value, label, sub]) => (
                    <button key={value} type="button" onClick={() => setMode(value)} aria-pressed={mode === value} className={`border p-4 text-left transition-colors ${mode === value ? "border-[#f4d44d] bg-[#14120a]" : "border-[#262C35] bg-[#0E1115] hover:border-[#6B7380]"}`}>
                      <span className="block font-mono text-[12px] uppercase tracking-[0.14em] text-[#E6E9EE]">{label}</span>
                      <span className="mt-1 block font-sans text-[13px] text-[#8B93A1]">{sub}</span>
                    </button>
                  ))}
                </div>
                <div role="tablist" aria-label="Language" className="inline-flex gap-1 border border-[#262C35] bg-[#0E1115] p-1">
                  {(["python", "typescript"] as const).map((value) => (
                    <button key={value} type="button" role="tab" aria-selected={lang === value} onClick={() => pickLang(value)} className={`h-8 px-5 font-mono text-[11px] uppercase tracking-widest transition-colors ${lang === value ? "bg-[#E6E9EE] !text-[#090909]" : "text-[#8B93A1] hover:text-[#E6E9EE]"}`}>{value}</button>
                  ))}
                </div>
              </div>
            ) : null}
            {current === "gateway" ? (
              <div className="space-y-4">
                <div role="tablist" aria-label="Provider" className="inline-flex gap-1 border border-[#262C35] bg-[#0E1115] p-1">
                  {GATEWAY_PROVIDERS.map((value) => (
                    <button key={value} type="button" role="tab" aria-selected={provider === value} onClick={() => setProvider(value)} className={`h-8 px-5 font-mono text-[11px] uppercase tracking-widest transition-colors ${provider === value ? "bg-[#E6E9EE] !text-[#090909]" : "text-[#8B93A1] hover:text-[#E6E9EE]"}`}>{GATEWAY_PROVIDER_LABELS[value]}</button>
                  ))}
                </div>
                <Code code={gatewayCode("YOUR_UNCOIL_KEY")} id="gateway" file={lang === "python" ? "client.py" : "client.ts"} copied={done === "gateway"} failed={failed === "gateway"} onCopy={() => copy("gateway", gatewayCode(apiKey || "YOUR_UNCOIL_KEY"))} />
                <p className="font-sans text-[12px] leading-5 text-[#8B93A1]">
                  {apiKey ? "Copy puts your new key in the snippet. " : "Put your Uncoil key where it says YOUR_UNCOIL_KEY (create one on the API keys page). "}
                  Your {GATEWAY_PROVIDER_LABELS[provider]} key stays in its usual place and is never stored. Claude Code and Codex can use the gateway too, see the <a href="https://www.uncoil.dev/docs/ai-gateway" className="underline hover:text-[#f4d44d]">gateway guide</a>.
                </p>
              </div>
            ) : null}
            {current === "prompt" ? (
              <div className="space-y-4">
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap border border-[#1F242C] bg-[#0B0D10] p-4 font-mono text-[12px] leading-relaxed text-[#E6E9EE]">{agentPrompt}</pre>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => copy("prompt", agentPrompt)} className="inline-flex h-10 items-center gap-2 bg-[#f4d44d] px-5 font-mono text-[11px] uppercase tracking-[0.14em] !text-[#090909] transition-colors hover:bg-[#fff4b5]">
                    {done === "prompt" ? <Check className="size-4" /> : <Copy className="size-4" />}
                    {done === "prompt" ? "Copied" : failed === "prompt" ? "Copy failed" : "Copy prompt"}
                  </button>
                  {agentLinks(agentPrompt).map((link) => (
                    <a key={link.id} href={link.href} {...(link.id === "cursor" ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="inline-flex h-10 items-center gap-2 border border-[#262C35] px-4 font-mono text-[11px] uppercase tracking-[0.1em] !text-[#E6E9EE] transition-colors hover:border-[#f4d44d]">
                      <ExternalLink className="size-4" aria-hidden="true" />
                      {link.label}
                    </a>
                  ))}
                </div>
                <p className="font-sans text-[12px] leading-5 text-[#8B93A1]">The open buttons type the prompt in for you; press Enter there to start. Claude Code opens in your home folder, so tell it which project to set up.</p>
              </div>
            ) : null}
            {current === "install" ? <Code code={snippet.install} id="install" file="terminal" copied={done === "install"} failed={failed === "install"} onCopy={() => copy("install", snippet.install)} /> : null}
            {current === "instrument" ? <Code code={snippet.code} id="code" file={snippet.file} copied={done === "code"} failed={failed === "code"} onCopy={() => copy("code", snippet.code)} /> : null}
            {current === "key" ? <KeyStep projectId={projectId} shown={shownEnv} hasKey={Boolean(apiKey)} done={done} failed={failed} onCopy={(id, text) => copy(id, text)} copyEnv={copyEnv} /> : null}
            {current === "verify" ? (
              <div className="max-w-[560px] border border-[#1F242C] bg-[#0E1115] font-mono" role="status" aria-live="polite">
                <div className="flex items-center justify-between border-b border-[#1F242C] px-4 py-3 text-[10px] uppercase tracking-[0.16em]">
                  <span className="flex items-center gap-2 text-[#E6E9EE]">
                    <span className={`size-2 bg-[#f4d44d] ${arrived ? "" : "animate-pulse motion-reduce:animate-none"}`} />
                    {arrived ? "Trace received" : "Waiting for first trace"}
                  </span>
                  <span className="text-[#8B93A1]">{arrived ? "connected" : `${mm}:${ss}`}</span>
                </div>
                <div className="space-y-2.5 px-4 py-5">
                  {BARS.map((bar, i) => (
                    <div key={i} className="grid grid-cols-[80px_1fr] items-center gap-3">
                      <span className="truncate text-[10px] text-[#8B93A1]">{bar.name}</span>
                      <div className="relative h-3 bg-[#ffffff0d]">
                        <motion.div
                          className="absolute inset-y-0 origin-left bg-[#f4d44d]"
                          style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                          initial={false}
                          animate={arrived || reduce ? { scaleX: 1, opacity: arrived ? 1 : 0.25 } : { scaleX: [0, 1, 1, 0], opacity: [0.2, 0.55, 0.55, 0.2] }}
                          transition={arrived || reduce ? { duration: 0.4 } : { duration: 3.2, repeat: Infinity, delay: i * 0.25, ease: "easeInOut" }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="border-t border-[#1F242C] px-4 py-3 text-[11px] text-[#8B93A1]">{arrived ? "Your agent is connected." : <>Nothing yet? Run <code className="font-mono text-[#E6E9EE]">{snippet.doctor}</code> to check your setup.</>}</div>
              </div>
            ) : null}
          </div>

          <div className="mt-8 flex items-center justify-between border-t border-[#1F242C] pt-4">
            <button type="button" onClick={() => setStep((v) => Math.max(0, v - 1))} disabled={step === 0} className="h-10 border border-[#262C35] px-5 font-mono text-[11px] uppercase tracking-[0.14em] !text-[#E6E9EE] transition-colors hover:border-[#f4d44d] disabled:opacity-30">Back</button>
            {!isLast ? (
              <button type="button" onClick={() => setStep((v) => v + 1)} className="inline-flex h-10 items-center gap-2 bg-[#f4d44d] px-6 font-mono text-[11px] uppercase tracking-[0.14em] !text-[#090909] transition-colors hover:bg-[#fff4b5]">Next <ArrowRight className="size-4" /></button>
            ) : (
              <Link href={lastStepHref(projectId, firstRun?.runId)} className="inline-flex h-10 items-center gap-2 bg-[#f4d44d] px-6 font-mono text-[11px] uppercase tracking-[0.14em] !text-[#090909] transition-colors hover:bg-[#fff4b5]">{arrived ? "Open your trace" : "Open tracing"} <ArrowRight className="size-4" /></Link>
            )}
          </div>
        </motion.section>

        <div className="min-w-0 space-y-4 lg:col-span-2 xl:col-span-1">
          {aside}
          <section className="border border-[#1F242C] bg-[#0E1115] p-4">
            <h2 className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">Stuck?</h2>
            <p className="mt-2 font-sans text-[13px] leading-5 text-[#8B93A1]">The full guide covers frameworks, environments and troubleshooting.</p>
            <a href="https://www.uncoil.dev/docs/quickstart" className="mt-3 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] !text-[#E6E9EE] hover:!text-[#f4d44d]"><BookOpen className="size-4" /> Full guide</a>
          </section>
        </div>
      </div>

      <details className="mt-8 border border-[#1F242C] bg-[#0E1115]">
        <summary className="cursor-pointer px-4 py-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#B8BEC9]">Optional · grade your own runs from code</summary>
        <div className="space-y-3 px-4 pb-4">
          <p className="font-sans text-[13px] text-[#8B93A1]">Let your agent score each run. Scores appear on the Scores page.</p>
          <Code code={scoreSnippet(lang, projectId)} id="score" file={lang === "python" ? "score.py" : "score.ts"} copied={done === "score"} failed={failed === "score"} onCopy={() => copy("score", scoreSnippet(lang, projectId))} />
        </div>
      </details>
    </div>
  );
}

type EnvLines = ReturnType<typeof keyEnvLines>;

/** The .env step: copies the one-time key while the session still holds it, otherwise points to creating a new key. */
export function KeyStep({ projectId, shown, copyEnv, hasKey, done, failed = null, onCopy }: { projectId: string; shown: EnvLines; copyEnv: EnvLines; hasKey: boolean; done: string | null; failed?: string | null; onCopy: (id: string, text: string) => void }) {
  return (
    <div className="space-y-4">
      <Code code={shown.dotenv} id="env" file=".env" copied={hasKey && done === "env"} failed={hasKey && failed === "env"} onCopy={hasKey ? () => onCopy("env", copyEnv.dotenv) : undefined} />
      <Code code={shown.powershell} id="powershell" file="Windows PowerShell" copied={hasKey && done === "powershell"} failed={hasKey && failed === "powershell"} onCopy={hasKey ? () => onCopy("powershell", copyEnv.powershell) : undefined} />
      {hasKey ? null : (
        <Link href={`/dashboard/${projectId}/api-keys`} className="inline-flex h-10 items-center gap-2 bg-[#f4d44d] px-5 font-mono text-[11px] uppercase tracking-[0.14em] !text-[#090909] transition-colors hover:bg-[#fff4b5]">Create a key <ArrowRight className="size-4" /></Link>
      )}
    </div>
  );
}

function Code({ code, file, copied, failed = false, onCopy }: { code: string; id: string; file: string; copied: boolean; failed?: boolean; onCopy?: () => void }) {
  return (
    <div className="overflow-hidden border border-[#1F242C] bg-[#0B0D10]">
      <div className="flex items-center justify-between border-b border-[#1F242C] bg-[#0E1115] px-3 py-2">
        <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#8a8a84]">
          <span className="size-1.5 bg-[#f4d44d]" /> {file}
        </span>
        {onCopy ? (
          <button type="button" onClick={onCopy} className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] !text-[#c9c9c2] hover:!text-[#f4d44d]" aria-label={`Copy ${file}`}>
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : failed ? "Copy failed" : "Copy"}
          </button>
        ) : null}
      </div>
      {failed ? <p role="status" className="px-4 pt-3 font-mono text-[11px] text-[#f4d44d]">Copy was blocked. Select the text below and copy it.</p> : null}
      <pre className={`overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed text-[#eceae3] ${failed ? "select-all" : ""}`}>{code}</pre>
    </div>
  );
}
