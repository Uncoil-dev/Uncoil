"use client";

import { useSyncExternalStore } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { readLocalStorage } from "@/lib/safe-storage";

const never = () => () => undefined;

/** Only a project from the account's own list counts: the browser may remember one from another account. */
export function pickProject<T extends { _id: string }>(projects: T[] | undefined, inAddress: string | null, last: string | null) {
  const wanted = inAddress ?? last;
  return projects?.find((item) => item._id === wanted) ?? (inAddress ? null : projects?.[0]) ?? null;
}

/**
 * The project the settings are about: the one in the address, else the one that was open last, else the first.
 * `projects` is undefined until sign-in is ready, because the list is empty before that.
 */
export function useSettingsProject() {
  const params = useParams();
  const { isAuthenticated } = useConvexAuthReadiness();
  const projects = useQuery(api.projects.getProjectsByUserOrOrg, isAuthenticated ? {} : "skip");
  const last = useSyncExternalStore(never, () => readLocalStorage("uncoil.lastProjectId"), () => null);
  const inAddress = typeof params?.projectId === "string" ? params.projectId : null;
  const project = pickProject(projects, inAddress, last);
  return { projects, project, projectId: inAddress ?? project?._id ?? null };
}
