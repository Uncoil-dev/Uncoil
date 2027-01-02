import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./functions";
import { sendEmail } from "./notify";
import { uncoilOnly } from "../src/lib/self-hosted";
import { backupProblem, listFiles, parseStorage, readableSize } from "../src/lib/backup-check";

const RETRY_MS = 60 * 60 * 1000;
const MAX_TRIES = 6;

/**
 * Emails the operator when last night's backup is missing, almost empty or much smaller than the others. It looks at the
 * stored files themselves, so it also notices a backup job that never ran. Off until BACKUP_WATCH_STORAGE is set.
 * `report` sends the email even when all is well, to prove the check works.
 */
export const check = internalAction({
  args: { report: v.optional(v.boolean()), tries: v.optional(v.number()) },
  handler: async (ctx, { report = false, tries = 1 }) => {
    const setting = process.env.BACKUP_WATCH_STORAGE;
    const to = process.env.UNCOIL_ABUSE_ALERT_EMAIL || uncoilOnly("kb@uncoil.dev");
    if (!setting || !to) {
      if (report) throw new Error("The backup check is off: the storage or the email address is not set.");
      return;
    }
    const good: string[] = [];
    const bad: string[] = [];
    try {
      const storage = parseStorage(setting);
      await Promise.all(storage.folders.map(async (folder) => {
        try {
          const files = await listFiles(storage, folder);
          const wrong = backupProblem(files);
          if (wrong) bad.push(`${folder}: ${wrong}`);
          else good.push(`${folder}: fine. ${files.length} kept, the largest is ${readableSize(Math.max(...files.map((file) => file.size)))}.`);
        } catch (error) {
          bad.push(`${folder}: the backups could not be checked. ${error instanceof Error ? error.message : ""}`.trim());
        }
      }));
    } catch (error) {
      bad.push(`The backups could not be checked. ${error instanceof Error ? error.message : ""}`.trim());
    }
    if (!bad.length && !report) return;
    const lines = [...bad.sort(), ...good.sort(), ...(bad.length ? ["Old backups are deleted after a while, so fix this soon. You get this email every morning until it is fixed."] : [])];
    const result = await sendEmail({
      to: [to],
      subject: bad.length ? "Last night's backup needs a look" : "Backups are fine",
      text: lines.join("\n\n"),
      html: lines.map((line) => `<p>${line}</p>`).join(""),
      idempotencyKey: `backup-watch-${report ? Date.now() : new Date().toISOString().slice(0, 10)}`,
    });
    if (result.ok) return;
    console.error("[backup-watch] email not sent", result.error);
    if (tries < MAX_TRIES) await ctx.scheduler.runAfter(RETRY_MS, internal.backupWatch.check, { report, tries: tries + 1 });
  },
});
