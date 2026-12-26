"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { rememberSetupProject } from "@/lib/setup-project";
import { EmptyState } from "./empty/empty-state";
import { SampleTrace } from "./empty/samples";
import { FirstTraceSnippet } from "./first-trace-snippet";
import { SampleRuns } from "./sample-runs";
import { LoadSampleDataButton } from "./tracing/sample-data-controls";

/**
 * Shown on a dashboard page when the project has no data at all yet: says what the page will show
 * and points to the one thing that fills it (sending a first trace).
 */
export function FirstTraceEmpty({
  projectId,
  title,
  description,
  showSnippet = true,
  sample,
  eyebrow = "Waiting for your first trace",
  sampleRuns,
  onSampleLoaded,
}: {
  projectId: string;
  title: string;
  description: string;
  showSnippet?: boolean;
  /** A picture of this page with data. Defaults to a trace waterfall. */
  sample?: ReactNode;
  eyebrow?: string;
  /** Show a few labelled sample runs under the setup steps. On by default for the Tracing page. */
  sampleRuns?: boolean;
  /** When set, offers a button that fills the project with removable sample data, then calls this. */
  onSampleLoaded?: () => void;
}) {
  const showSampleRuns = sampleRuns ?? !sample;
  const base = `/dashboard/${encodeURIComponent(projectId)}`;
  const project = useQuery(api.projects.getProjectById, showSnippet ? { projectId: projectId as Id<"projects"> } : "skip");
  useEffect(() => { if (showSnippet) rememberSetupProject(projectId); }, [showSnippet, projectId]);
  return (
    <div data-testid="first-trace-empty" className="px-3">
      <EmptyState
        eyebrow={eyebrow}
        title={title}
        why={description}
        sample={sample ?? <SampleTrace />}
        action={{ label: "Send your first trace", href: `${base}/quickstart` }}
        secondary={{ label: "Look at the demo", href: "/demo" }}
      >
        {showSnippet ? <FirstTraceSnippet projectId={projectId} projectName={project?.name} /> : null}
        <p className="mt-3 font-mono text-[11px] text-[#8B93A1]">
          Sent one and still see nothing?{" "}
          <Link href="/docs/troubleshooting" className="underline underline-offset-4 hover:text-[#E6E9EE]">Check the usual causes</Link>, or run <code>npx @uncoil.dev/sdk doctor</code>.
        </p>
        {onSampleLoaded ? <LoadSampleDataButton projectId={projectId} onDone={onSampleLoaded} /> : null}
      </EmptyState>
      {showSampleRuns ? <SampleRuns /> : null}
    </div>
  );
}
