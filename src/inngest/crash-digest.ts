import { sendCrashDigest } from "@/lib/crash-report";
import { inngest } from "@/lib/inngest";
import { recordJobRun } from "@/lib/job-health";

/** Hourly, mails one list of the site errors queued since the last digest. Sends nothing when there are none. */
export const crashDigest = inngest.createFunction(
  { id: "crash-digest", name: "Email the hourly site error digest", retries: 2, triggers: [{ cron: "7 * * * *" }] },
  async ({ step }) => {
    const result = await step.run("send-digest", () => sendCrashDigest());
    await recordJobRun("crash-digest");
    return result;
  },
);
