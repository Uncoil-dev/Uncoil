"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { ManualCopy, copyText } from "@/components/marketing/home/copy-prompt";
import { FullPrompt, nextTab } from "@/components/marketing/home/setup";
import type { SetupTab } from "@/components/onboarding/live-state";
import { ActionBar, SETUP_BOX, SetupHeading } from "@/components/onboarding/setup-frame";
import { captureAnalytics } from "@/lib/analytics";
import { buildAgentPrompt, loginCommand } from "@/lib/quickstart-agent-prompt";
import { getDeploymentRegion } from "@/lib/regions";
import { INSTALL_COMMANDS, LIBRARY_SETUPS } from "@/lib/setup-snippets";

export const CONNECT_TABS: readonly { id: SetupTab; label: string }[] = [
  { id: "agent", label: "With my coding agent" },
  { id: "hand", label: "By hand" },
];

const FOCUS = "outline-none focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d]";
const FOOT_LINK = "underline underline-offset-4 outline-none !text-[#ECEAE3]/70 hover:!text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-[#f4d44d] @max-[939px]:inline-flex @max-[939px]:min-h-11 @max-[939px]:items-center";

type Props = {
  projectId: string;
  projectName?: string;
  /** The project's one-time key while this tab still holds it, else empty: the prompt then signs in instead. */
  apiKey: string;
  /** False until the browser's storage was read, so the texts that depend on the key never flip on screen. */
  ready?: boolean;
  sdk: "python" | "typescript" | null;
  tab: SetupTab;
  onTab: (tab: SetupTab) => void;
  onPickSdk: (sdk: "python" | "typescript") => void;
  onCopied: () => void;
  /** An offer above the box on a narrow page. It has the yellow button there, so the copy bar gives its own up. */
  offer?: ReactNode;
};

/** The step where people connect their agent: one prompt for a coding agent, or two things to copy by hand. */
export function ConnectAgent({ tab, onTab, offer, ...props }: Props) {
  const [handDone, setHandDone] = useState(false);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const line = tab === "agent"
    ? "Paste one prompt into Claude Code, Cursor, Codex or similar."
    : handDone ? "Now run your agent once." : "Two things to copy, then run your agent once.";

  function show(next: SetupTab) {
    // Another tab starts over, with nothing copied yet.
    if (next !== tab) setHandDone(false);
    onTab(next);
  }

  function onKeyDown(event: KeyboardEvent, index: number) {
    const next = nextTab(event.key, index, CONNECT_TABS.length);
    if (next === null) return;
    event.preventDefault();
    show(CONNECT_TABS[next].id);
    tabs.current[next]?.focus();
  }

  return (
    <>
      <SetupHeading title="Connect your agent" line={line} />
      {offer}
      <div className={`${SETUP_BOX} mt-[22px] min-h-0 flex-1`}>
        <div role="tablist" aria-label="How to connect" className="grid shrink-0 grid-cols-2 border-b-2 border-[#ECEAE3] font-mono text-[11px] font-medium uppercase tracking-[0.06em] @min-[940px]:tracking-[0.12em]">
          {CONNECT_TABS.map(({ id, label }, index) => (
            <button key={id} ref={(element) => { tabs.current[index] = element; }} type="button" role="tab" id={`connect-tab-${id}`} aria-selected={tab === id} aria-controls="connect-panel" tabIndex={tab === id ? 0 : -1} onClick={() => show(id)} onKeyDown={(event) => onKeyDown(event, index)}
              className={`relative h-11 px-1 uppercase transition-colors ${FOCUS} ${tab === id ? "bg-[#ECEAE3] !text-[#090909]" : "!text-[#ECEAE3]/55 hover:bg-[#ECEAE3]/10 hover:!text-[#ECEAE3]"}`}>
              {label}
              {tab === id ? <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 bg-[#f4d44d]" /> : null}
            </button>
          ))}
        </div>
        <div id="connect-panel" role="tabpanel" aria-labelledby={`connect-tab-${tab}`} className="flex min-h-0 flex-1 flex-col">
          {tab === "agent" ? <WithAgent {...props} outlineWhenNarrow={Boolean(offer)} /> : <ByHand {...props} onAllCopied={setHandDone} />}
        </div>
      </div>
    </>
  );
}

function WithAgent({ projectId, projectName, apiKey, ready = true, onCopied, outlineWhenNarrow }: Omit<Props, "tab" | "onTab" | "offer"> & { outlineWhenNarrow: boolean }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const prompt = useMemo(() => buildAgentPrompt({ lang: "both", region: getDeploymentRegion(), projectId, apiKey, projectName }), [projectId, apiKey, projectName]);
  const shown = apiKey ? prompt.replaceAll(apiKey, `${apiKey.slice(0, 18)}••••••••`) : prompt;

  async function copy() {
    const ok = await copyText(prompt);
    setCopied(ok);
    setManual(!ok);
    // A blocked copy opens the text to copy by hand, so it counts as the start of the wait too.
    onCopied();
    if (ok) captureAnalytics("setup_copied", { what: "prompt", has_key: Boolean(apiKey) });
  }

  const lines = ["Installs the Uncoil SDK", ready ? (apiKey ? "Saves your key in .env.local" : "Signs you in in the browser") : "", "Adds tracing to your agent and its tools", "Runs your agent and checks it arrived"];
  const note = !ready ? "" : apiKey ? "Your key is inside, so paste it nowhere else." : "You approve one sign-in in your browser.";
  return (
    <>
      <ol className="grid flex-1 content-evenly px-6 pt-[22px] text-[16.5px] leading-6 text-[#ECEAE3]">
        {lines.map((text, index) => (
          <li key={index} className="grid min-h-6 grid-cols-[28px_minmax(0,1fr)] @max-[939px]:py-1"><span aria-hidden="true" className="font-mono text-[13px] leading-6 text-[#f4d44d]">{index + 1}</span>{text}</li>
        ))}
      </ol>
      <div className="mb-3 ml-[52px] mt-1.5"><FullPrompt prompt={shown} note={apiKey ? "Your key is hidden here. The copy button puts it in." : undefined} className="" /></div>
      <ActionBar
        onClick={() => void copy()}
        disabled={!ready}
        tone={copied ? "done" : "yellow"}
        outlineWhenNarrow={outlineWhenNarrow}
        title={copied ? "Copied. Now paste it" : "Copy setup prompt"}
        note={copied ? "Open your coding agent in your agent's folder and paste it there." : note}
        icon={copied ? <Check strokeWidth={3} /> : <Copy />}
      />
      {manual ? <ManualCopy text={prompt} onClose={() => setManual(false)} className="bottom-20 left-0" /> : null}
      <span role="status" className="sr-only">{copied ? "Prompt copied. Paste it into your coding agent." : ""}</span>
    </>
  );
}

type HandLang = keyof typeof LIBRARY_SETUPS;
const HAND_LANGS: readonly { id: HandLang; label: string; sdk: "python" | "typescript" }[] = [
  { id: "python", label: "Python", sdk: "python" },
  { id: "typescript", label: "TypeScript", sdk: "typescript" },
  { id: "nextjs", label: "Next.js", sdk: "typescript" },
];

/** The two commands of the by-hand setup. The note about the key only fits, and is only needed, where the sign-in has no option after it. */
export function installSteps(lang: HandLang) {
  const { sdk } = HAND_LANGS.find((item) => item.id === lang)!;
  const login = loginCommand(sdk, getDeploymentRegion());
  const copy = `${INSTALL_COMMANDS[sdk]}\n${login}`;
  return { copy, shown: login.includes(" --") ? copy : `${copy}  # saves your key in .env.local` };
}

function ByHand({ projectId, apiKey, ready = true, sdk, onPickSdk, onCopied, onAllCopied }: Omit<Props, "tab" | "onTab" | "offer"> & { onAllCopied: (done: boolean) => void }) {
  const [picked, setPicked] = useState<HandLang | null>(null);
  const [library, setLibrary] = useState("openai");
  const [copied, setCopied] = useState<readonly string[]>([]);
  const [manual, setManual] = useState<string | null>(null);
  const lang = picked ?? sdk ?? "python";
  const { sdk: package_ } = HAND_LANGS.find((item) => item.id === lang)!;
  const libraries = LIBRARY_SETUPS[lang];
  const setup = libraries.find((item) => item.id === library) ?? libraries[0];
  const install = installSteps(lang);
  const installId = `install-${package_}`;
  const codeId = `code-${lang}-${setup.id}`;
  const next = !copied.includes(installId) ? installId : !copied.includes(codeId) ? codeId : null;

  async function copy(id: string, text: string) {
    const ok = await copyText(text);
    setManual(ok ? null : id);
    if (id !== "key") onCopied();
    if (!ok) return;
    const now = [...copied, id];
    setCopied(now);
    onAllCopied(now.includes(installId) && now.includes(codeId));
    if (id === "key") captureAnalytics("api_key_copied", { issuance_flow: "onboarding" });
    else captureAnalytics("setup_copied", { what: id === installId ? "install" : "code", lang, library: setup.id, has_key: Boolean(apiKey) });
  }

  function choose(nextLang: HandLang, nextLibrary: string) {
    const target = HAND_LANGS.find((item) => item.id === nextLang)!;
    const id = (LIBRARY_SETUPS[nextLang].find((item) => item.id === nextLibrary) ?? LIBRARY_SETUPS[nextLang][0]).id;
    onAllCopied(copied.includes(`install-${target.sdk}`) && copied.includes(`code-${nextLang}-${id}`));
  }

  const part = (id: string, number: number, title: string, code: string, text: string, className: string) => (
    <div className={`relative flex flex-col py-[11px] pl-4 pr-4 @min-[940px]:pl-5 ${className}`}>
      <h2 className="flex shrink-0 gap-2.5 pr-10 font-sans text-[13.5px] font-medium normal-case leading-5 tracking-normal text-[#ECEAE3]"><span aria-hidden="true" className="w-2.5 font-mono text-[12.5px] font-normal text-[#f4d44d]">{number}</span>{title}</h2>
      <pre tabIndex={0} aria-label={title} className="mt-1 min-h-0 flex-1 overflow-auto font-mono text-[12px] leading-[17px] text-[#ECEAE3] outline-none [scrollbar-color:rgba(236,234,227,0.28)_transparent] [scrollbar-width:thin] focus-visible:outline-1 focus-visible:outline-[#f4d44d] @max-[939px]:max-h-44 @min-[940px]:pl-5"><Code text={code} /></pre>
      <button type="button" onClick={() => void copy(id, text)} aria-label={copied.includes(id) ? `Copied: ${title}` : `Copy: ${title}`} className={`absolute right-0 top-0 grid size-11 place-items-center transition-colors ${FOCUS} ${next === id ? "bg-[#f4d44d] !text-[#090909] hover:bg-[#fff4b5] focus-visible:outline-[#090909]" : copied.includes(id) ? "bg-[#090909] !text-[#f4d44d]" : "bg-[#090909] !text-[#ECEAE3]/70 hover:!text-[#f4d44d]"}`}>
        {copied.includes(id) ? <Check aria-hidden="true" className="size-4" strokeWidth={3} /> : <Copy aria-hidden="true" className="size-4" />}
      </button>
      {manual === id ? <ManualCopy text={text} onClose={() => setManual(null)} className="right-0 top-11" /> : null}
    </div>
  );

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-stretch justify-between border-b border-[#ECEAE3]/15">
        <div role="group" aria-label="Language" className="flex font-mono text-[11px] font-medium uppercase tracking-[0.06em] @min-[940px]:tracking-[0.12em]">
          {HAND_LANGS.map((item) => (
            <button key={item.id} type="button" aria-pressed={lang === item.id} onClick={() => { setPicked(item.id); choose(item.id, library); onPickSdk(item.sdk); }} className={`h-11 px-3 uppercase @min-[940px]:h-10 @min-[940px]:px-4 ${FOCUS} ${lang === item.id ? "!text-[#ECEAE3] shadow-[inset_0_-3px_0_#f4d44d]" : "!text-[#ECEAE3]/55 hover:!text-[#ECEAE3]"}`}>{item.label}</button>
          ))}
        </div>
        <label className="relative flex min-w-0 items-center border-[#ECEAE3]/15 @max-[939px]:w-full @max-[939px]:border-t @min-[940px]:flex-1 @min-[940px]:border-l">
          <span className="sr-only">What does your agent use?</span>
          <select value={setup.id} onChange={(event) => { setLibrary(event.target.value); choose(lang, event.target.value); }} className={`h-11 w-full appearance-none truncate bg-[#090909] pl-4 pr-9 font-mono text-[12px] !text-[#ECEAE3] @min-[940px]:h-10 ${FOCUS}`}>
            {libraries.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3.5 size-3.5" />
        </label>
      </div>
      {part(installId, 1, "Install Uncoil and sign in", install.shown, install.copy, "shrink-0 border-b border-[#ECEAE3]/15")}
      {part(codeId, 2, "Mark your agent and its tools", setup.code, setup.code, "min-h-0 flex-1")}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 border-t border-[#ECEAE3]/15 px-4 text-[13px] text-[#ECEAE3]/55 @min-[940px]:h-10 @min-[940px]:px-5">
        <span className="relative">
          {!ready ? "" : apiKey
            ? <>Only need the key? <button type="button" onClick={() => void copy("key", apiKey)} className={FOOT_LINK}>{copied.includes("key") ? "Copied" : "Copy key"}</button></>
            : <>Only need a key? <Link href={`/dashboard/${projectId}/api-keys`} className={FOOT_LINK}>API keys</Link></>}
          {manual === "key" ? <ManualCopy text={apiKey} onClose={() => setManual(null)} className="bottom-9 left-0" /> : null}
        </span>
        <a href="https://www.uncoil.dev/docs/integrations#voice-platforms" target="_blank" rel="noopener noreferrer" className={FOOT_LINK}>Vapi, Retell and others</a>
      </div>
      <span role="status" className="sr-only">{copied.length ? (next === null ? "Copied. Now run your agent once." : "Copied") : ""}</span>
    </>
  );
}

/** Setup code with its comments dimmed. */
function Code({ text }: { text: string }) {
  return text.split("\n").map((line, index) => {
    const at = line.search(/(^|\s)(#|\/\/)\s/);
    return <span key={index}>{at < 0 ? line : <>{line.slice(0, at)}<span className="text-[#ECEAE3]/55">{line.slice(at)}</span></>}{"\n"}</span>;
  });
}
