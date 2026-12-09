import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest";
import { labelRuns, labelRunsSweep } from "@/inngest/run-labels";
import { buildTopicMap, dailyTopicMaps } from "@/inngest/topics";
import { errorCameBack } from "@/inngest/error-came-back";
import { processSpan, processAlert, onboardingReminder, dailyRetention } from "@/lib/inngest-functions";

/**
 * Inngest serve route — handles all Inngest lifecycle events
 * (function registration, execution, retries, etc.)
 */
export const { GET, POST, PUT } = serve({
  client: inngest,
<<<<<<< HEAD
  functions: [processSpan, processAlert, onboardingReminder, dailyRetention, buildTopicMap, dailyTopicMaps, labelRuns, labelRunsSweep],
=======
  functions: [processSpan, processAlert, onboardingReminder, dailyRetention, buildTopicMap, dailyTopicMaps, errorCameBack],
>>>>>>> claude/failure-types-storage-4
});
