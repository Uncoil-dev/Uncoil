"use client";

import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Copy } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { SettingsBlock, SettingsRow, settingsButton } from "./settings/settings-ui";
import { MCP_CLIENT_TABS, mcpSetup, type McpClientId } from "@/lib/mcp-clients";

const DOCS_MCP = "https://www.uncoil.dev/api/docs/mcp";

function ago(timestamp: number | null | undefined) {
  if (!timestamp) return null;
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}

function Snippet({ title, note, code }: { title: string; note?: string; code: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(code); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* the code stays visible to select by hand */ }
  }
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-[#E6E9EE]">{title}</p>
        <button type="button" onClick={() => void copy()} aria-label={`Copy ${title}`} className="inline-flex items-center gap-1.5 border border-[#262C35] !bg-transparent px-2 py-1 text-[12px] !text-[#E6E9EE] hover:border-[#F4D44D]">
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}{copied ? "Copied" : "Copy"}
        </button>
      </div>
      {note ? <p className="mt-1 text-[12px] leading-5 text-[#8B93A1]">{note}</p> : null}
      <pre className="mt-2 overflow-x-auto border border-[#262C35] bg-[#0B0D10] p-3 font-mono text-[11px] leading-5 text-[#E6E9EE]"><code>{code}</code></pre>
    </div>
  );
}

/** Three ways to reach this project from outside the dashboard, each with something you can paste, and a live check that it worked. */
export function UncoilMcpCli({ projectId }: { projectId: string }) {
  const project = useQuery(api.projects.getProjectById, { projectId: projectId as Id<"projects"> });
  const [origin, setOrigin] = useState("https://eu.cloud.uncoil.dev");
  const [client, setClient] = useState<"claude" | "json">("claude");
  const [editor, setEditor] = useState<McpClientId>("claude-code");
  const editorTab = MCP_CLIENT_TABS.find((tab) => tab.id === editor) ?? MCP_CLIENT_TABS[0];
  const editorSetup = mcpSetup(editor, origin);
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => { setOrigin(window.location.origin); }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const used = project?.apiKeyLastUsedAt ?? null;
  const steps = [
    { n: "1", title: "Sign in from your terminal", body: (
      <div className="grid gap-5">
        <Snippet title="Log in and save the key" note="Opens your browser, you pick this project, and the key is saved to .env.local in the current folder. Nothing to copy by hand." code={`npx "@uncoil.dev/sdk" login`} />
        <Snippet title="Check that everything works" note="Checks the key, the region and the network, then sends one test trace that shows up in Tracing." code={`npx "@uncoil.dev/sdk" doctor`} />
      </div>
    ) },
    { n: "2", title: "Let your coding agent read your runs", body: (
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          {MCP_CLIENT_TABS.map((tab) => (
            <button key={tab.id} type="button" onClick={() => setEditor(tab.id)} className={`border px-3 py-1.5 text-[12px] ${editor === tab.id ? "border-[#F4D44D] !bg-[#F4D44D] !text-[#0B0D10]" : "border-[#262C35] !bg-transparent !text-[#E6E9EE] hover:border-[#F4D44D]"}`}>{tab.label}</button>
          ))}
        </div>
        <Snippet title={`Add the trace server to ${editorTab.label}`} note={editorSetup.kind === "command"
          ? `Run it in your project folder. It writes ${editorTab.file} and refers to your key as UNCOIL_API_KEY by name; the key itself is never written.`
          : `Add this to ${editorTab.file} in your project folder. It refers to your key as UNCOIL_API_KEY by name, so don't put the key itself in the file.`} code={editorSetup.code} />
        <p className="text-[12px] leading-5 text-[#8B93A1]">Editors do not read <code className="text-[#E6E9EE]">.env.local</code>. Set <code className="text-[#E6E9EE]">UNCOIL_API_KEY</code> in the shell you start the editor from, or the server answers 401. Your agent can then list runs, find failed runs and read one step.</p>
      </div>
    ) },
    { n: "3", title: "Let your coding agent read the docs", body: (
      <div className="grid gap-4">
        <div className="flex gap-2">
          {([["claude", "Claude Code"], ["json", "Cursor / VS Code / others"]] as const).map(([key, text]) => (
            <button key={key} type="button" onClick={() => setClient(key)} className={`border px-3 py-1.5 text-[12px] ${client === key ? "border-[#F4D44D] !bg-[#F4D44D] !text-[#0B0D10]" : "border-[#262C35] !bg-transparent !text-[#E6E9EE] hover:border-[#F4D44D]"}`}>{text}</button>
          ))}
        </div>
        {client === "claude"
          ? <Snippet title="Add the Uncoil docs server" code={`claude mcp add --transport http uncoil-docs ${DOCS_MCP}`} />
          : <Snippet title="MCP settings file" code={JSON.stringify({ mcpServers: { "uncoil-docs": { url: DOCS_MCP } } }, null, 2)} />}
        <p className="text-[12px] leading-5 text-[#8B93A1]">The server gives your agent three tools: <code className="text-[#E6E9EE]">list_docs</code>, <code className="text-[#E6E9EE]">search_docs</code> and <code className="text-[#E6E9EE]">read_doc</code>. It reads the public Uncoil docs only. It never sees your traces or your key.</p>
      </div>
    ) },
    { n: "4", title: "Send a step with plain HTTP", body: (
      <Snippet title="One step with curl" note="Use any language. Replace the key with a project key from API keys." code={`curl -X POST ${origin}/api/ingest \\
  -H "Authorization: Bearer $UNCOIL_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"spanId":"step-1","runId":"run-1","spanType":"llm_call","modelId":"claude-sonnet-5-6","createdAt":"${new Date().toISOString().slice(0, 19)}Z","latencyMs":420,"inputTokens":812,"outputTokens":96}'`} />
    ) },
  ];

  const paused = project?.apiKeyStatus && project.apiKeyStatus !== "active" ? project.apiKeyStatus : null;
  return (
    <SettingsBlock title="Connect your tools">
      {steps.map((step) => (
        <details key={step.n} className="group">
          <summary className="flex min-h-[46px] cursor-pointer list-none items-center justify-between gap-4 px-4 text-[13px] text-[#E6E9EE] outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4D44D] [&::-webkit-details-marker]:hidden">
            {step.title}
            <ChevronDown aria-hidden className="size-4 text-[#8B93A1] group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-4">{step.body}</div>
        </details>
      ))}
      <SettingsRow name="OpenTelemetry" text="Send the spans you already make to Uncoil.">
        <Link href="/docs/opentelemetry" className={settingsButton}>Open the guide</Link>
      </SettingsRow>
      <SettingsRow name="Last call from your code" text={paused ? <span className="text-[#ff9d9d]">This project&apos;s key is {paused}. {paused === "paused" ? "Turn it back on under API keys." : "Make a new one under API keys."}</span> : undefined}>
        <span className="font-mono text-[12.5px] text-[#C9CED6]">{project ? (used ? ago(used) : "Nothing received yet") : "…"}</span>
      </SettingsRow>
    </SettingsBlock>
  );
}
