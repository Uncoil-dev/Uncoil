"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { Check, Copy } from "lucide-react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { ManualCopy, copyText } from "@/components/marketing/home/copy-prompt";
import { ActionBar, SETUP_BOX, SETUP_LINK, SetupHeading } from "@/components/onboarding/setup-frame";
import { captureAnalytics } from "@/lib/analytics";
import { buildAgentPrompt } from "@/lib/quickstart-agent-prompt";
import { getDeploymentRegion } from "@/lib/regions";
import { rememberSetupProject } from "@/lib/setup-project";
import { SampleRunCard } from "./sample-run-card";
import { LoadSampleDataButton } from "./tracing/sample-data-controls";

/**
 * What a page shows while its project has no runs at all: what is missing, and the setup prompt to copy.
 * With `onSampleLoaded` it also shows a sample run, with a button that fills the project with removable sample data.
 */
export function FirstTraceEmpty({ projectId, title, line, onSampleLoaded }: {
  projectId: string;
  title: string;
  line: string;
  onSampleLoaded?: () => void;
}) {
  const project = useQuery(api.projects.getProjectById, { projectId: projectId as Id<"projects"> });
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const prompt = useMemo(() => buildAgentPrompt({ lang: "both", region: getDeploymentRegion(), projectId, projectName: project?.name }), [projectId, project?.name]);
  useEffect(() => rememberSetupProject(projectId), [projectId]);

  async function copy() {
    const ok = await copyText(prompt);
    setCopied(ok);
    setManual(!ok);
    if (ok) captureAnalytics("setup_copied", { what: "prompt", has_key: false });
  }

  return (
    <div data-testid="first-trace-empty" className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col justify-center px-5 py-10 font-sans lg:px-8">
      <div className="@container">
        <div className={`mx-auto grid max-w-[560px] grid-cols-[minmax(0,1fr)] gap-10 ${onSampleLoaded ? "@min-[880px]:max-w-none @min-[880px]:grid-cols-2 @min-[880px]:items-center @min-[880px]:gap-14" : ""}`}>
          <section>
            <SetupHeading title={title} line={line} />
            <div className={`${SETUP_BOX} mt-7`}>
              <ActionBar
                onClick={() => void copy()}
                tone={copied ? "done" : "yellow"}
                title={copied ? "Copied. Now paste it" : "Copy setup prompt"}
                note={copied ? "Open your coding agent in your agent's folder and paste it there." : "Paste it into your coding agent. It does the setup."}
                icon={copied ? <Check strokeWidth={3} /> : <Copy />}
              />
              {manual ? <ManualCopy text={prompt} onClose={() => setManual(false)} className="left-0 top-full mt-3" /> : null}
            </div>
            <span role="status" className="sr-only">{copied ? "Prompt copied. Paste it into your coding agent." : ""}</span>
            <div className="mt-3 flex flex-wrap gap-x-7">
              <Link href={`/dashboard/${encodeURIComponent(projectId)}/quickstart`} className={SETUP_LINK}>See all setup steps</Link>
              <Link href="/docs/troubleshooting#the-run-never-appears" className={SETUP_LINK}>Sent a run, but it is not here?</Link>
            </div>
          </section>
          {onSampleLoaded ? <SampleRunCard action={<LoadSampleDataButton projectId={projectId} onDone={onSampleLoaded} />} /> : null}
        </div>
      </div>
    </div>
  );
}
