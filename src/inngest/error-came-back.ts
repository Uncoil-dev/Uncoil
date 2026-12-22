import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
import { cameBackGroups } from "@/lib/fix-check";
import { inngest } from "@/lib/inngest";
import { recordJobRun } from "@/lib/job-health";
import { redactErrorText } from "@/lib/redaction";

/** Most projects checked in one pass; the rest wait for the next one. */
const MAX_PROJECTS = 200;

function jobSecret() {
  return process.env.UNCOIL_RETENTION_SECRET ?? process.env.TRACIFY_RETENTION_SECRET ?? "";
}

type Watched = { projectId: Id<"projects">; signature: string; resolvedAt: number };

/** Resolve times by group id for each project, in the order projects first appear. */
export function byProject(watched: Watched[]) {
  const out = new Map<Id<"projects">, Record<string, number>>();
  for (const row of watched) out.set(row.projectId, { ...out.get(row.projectId), [row.signature]: row.resolvedAt });
  return [...out].slice(0, MAX_PROJECTS);
}

/** Every 10 minutes, raises one alert for each resolved error group that failed again in a new run. */
export const errorCameBack = inngest.createFunction(
  { id: "error-came-back", name: "Alert when a resolved error comes back", retries: 1, triggers: [{ cron: "*/10 * * * *" }] },
  async ({ step }) => {
    const secret = jobSecret();
    if (!secret) return { skipped: true, reason: "job secret is not set" };
    const watched = await step.run("list-watched", () => getConvexClient().query(api.errorGroups.jobListWatched, { jobSecret: secret }));
    let alerts = 0;
    for (const [projectId, resolvedAt] of byProject(watched)) {
      alerts += await step.run(`check-${projectId}`, async () => {
        let sent = 0;
        for (const back of await cameBackGroups(projectId, resolvedAt)) {
          const ok = await getConvexClient().mutation(api.errorGroups.jobReportCameBack, {
            jobSecret: secret, projectId, signature: back.id, resolvedAt: resolvedAt[back.id], runId: back.runId, seenAt: back.seenAt, error: redactErrorText(back.error),
          });
          if (ok) sent++;
        }
        return sent;
      });
    }
    await recordJobRun("error-came-back");
    return { watched: watched.length, alerts };
  },
);
