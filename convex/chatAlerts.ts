import { v } from "convex/values";
import { internalAction, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { runAlertSlackPayload, runAlertTeamsPayload, siteBase } from "./alertMessages";
import { isInternalProject } from "../src/lib/internal-test";
import { alertPath, isRunAlert } from "../src/lib/alert-link";

const SITE = siteBase(process.env.SITE_URL);

/** The project's Slack and Teams addresses; kept internal so they never reach a client. */
export const webhooksForProject = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const project = await ctx.db.get(projectId);
    if (isInternalProject(project)) return { name: "", slack: null, teams: null };
    return { name: project?.name ?? "", slack: project?.slackWebhookUrl ?? null, teams: project?.teamsWebhookUrl ?? null };
  },
});

/** The saved address a test alert goes to. The caller has already checked that the person may administer the project. */
export const addressForTest = internalQuery({
  args: { projectId: v.id("projects"), channel: v.union(v.literal("slack"), v.literal("teams"), v.literal("discord")) },
  handler: async (ctx, { projectId, channel }): Promise<{ address: string | null; internalTest: boolean }> => {
    const project = await ctx.db.get(projectId);
    if (isInternalProject(project)) return { address: null, internalTest: true };
    return { address: project?.[`${channel}WebhookUrl`] ?? null, internalTest: false };
  },
});

async function post(channel: string, url: string, body: unknown) {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error(`${channel} alert failed`, { status: response.status });
  } catch (error) {
    console.error(`${channel} alert failed`, { error: error instanceof Error ? error.name : "unknown" });
  }
}

/** Posts one alert to the project's Slack and Teams channels. A failed post is logged, never retried or thrown. */
export const deliver = internalAction({
  args: { projectId: v.id("projects"), runId: v.string(), type: v.string(), message: v.string() },
  handler: async (ctx, args) => {
    const { name, slack, teams } = await ctx.runQuery(internal.chatAlerts.webhooksForProject, { projectId: args.projectId });
    const alert = { label: args.type.replace(/_/g, " "), projectName: name, message: args.message, runUrl: SITE + alertPath(args.projectId, args.runId, Date.now()), recovered: args.type === "evaluation_monitor_recovery", linkLabel: isRunAlert(args.runId) ? "View trace" : "View traces" };
    await Promise.all([
      slack ? post("Slack", slack, runAlertSlackPayload(alert)) : null,
      teams ? post("Teams", teams, runAlertTeamsPayload(alert)) : null,
    ]);
    return null;
  },
});
