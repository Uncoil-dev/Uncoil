"use client";

import { useEffect } from "react";

import { ErrorPage, NotFoundPage } from "@/components/marketing/status/status-page";
import { useProjectMissing } from "@/hooks/use-project-missing";
import { reportBrowserCrash } from "@/lib/report-browser-crash";

export default function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const projectMissing = useProjectMissing();
  useEffect(() => {
    console.error("Route error", error);
    reportBrowserCrash(error);
  }, [error]);

  if (projectMissing) return <NotFoundPage project />;
  return <ErrorPage reference={error.digest} onRetry={reset} />;
}
