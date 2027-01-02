"use client";

import { useEffect } from "react";
import Link from "next/link";

import { useProjectMissing } from "@/hooks/use-project-missing";
import { reportBrowserCrash } from "@/lib/report-browser-crash";
import { StatusScene, statusButton, statusButtonGhost } from "@/components/brand/status-scene";

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const projectMissing = useProjectMissing();
  useEffect(() => {
    console.error("Dashboard route error", error);
    reportBrowserCrash(error);
  }, [error]);

  return (
    <div className="flex justify-center px-4 py-10 sm:px-6" role="alert">
      <StatusScene
        compact
        code={projectMissing ? "404" : "500"}
        label="dashboard"
        title={projectMissing ? "Project not found." : "This view couldn't load."}
        body={projectMissing
          ? "The link may be missing a few characters, or the project was deleted or belongs to an account you can't open. Copy the whole link again, or go back to your projects."
          : "Something broke while loading your workspace. Try again, or go back to your projects."}
        broken
        detail={error.digest ? <p className="font-mono text-[11px] text-[#eceae3]/45">ref {error.digest}</p> : null}
        actions={
          <>
            {projectMissing ? null : <button type="button" onClick={() => reset()} className={statusButton}>Try again</button>}
            <Link href="/dashboard" className={projectMissing ? statusButton : statusButtonGhost}>Back to projects</Link>
          </>
        }
      />
    </div>
  );
}
