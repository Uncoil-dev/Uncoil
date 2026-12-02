"use client";

import { useEffect } from "react";

import { ErrorPage } from "@/components/marketing/status/status-page";
import { reportBrowserCrash } from "@/lib/report-browser-crash";

export default function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Route error", error);
    reportBrowserCrash(error);
  }, [error]);

  return <ErrorPage reference={error.digest} onRetry={reset} />;
}
