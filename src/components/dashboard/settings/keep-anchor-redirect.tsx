"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { SettingsLoading } from "./settings-ui";

/** Sends an old address on in the browser, which is the only place that knows the part after #. A server redirect drops it. */
export function KeepAnchorRedirect({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => { router.replace(to + window.location.hash); }, [router, to]);
  return <div className="p-6"><SettingsLoading /></div>;
}
