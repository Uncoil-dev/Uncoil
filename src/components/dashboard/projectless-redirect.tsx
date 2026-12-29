"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { BrandLoader } from "@/components/brand/brand-loader";
import { useSettingsProject } from "./settings/use-settings-project";

/** Where a dashboard page opened without a project should go: that page of the given project, or the picker. */
export function projectlessHref(page: string, projectId: string | null) {
  if (!projectId) return "/dashboard";
  const base = `/dashboard/${encodeURIComponent(projectId)}`;
  return page ? `${base}/${page}` : base;
}

/**
 * Pages under /dashboard need a project id; send visitors to one instead of rendering an empty page.
 * The last project is only used when this account can open it: the browser may remember one from another account.
 */
export function ProjectlessRedirect({ page }: { page: string }) {
  const router = useRouter();
  const { projects, projectId } = useSettingsProject();
  const ready = projects !== undefined;
  useEffect(() => {
    if (ready) router.replace(projectlessHref(page, projectId));
  }, [page, projectId, ready, router]);
  return <BrandLoader label="Opening your project" />;
}
