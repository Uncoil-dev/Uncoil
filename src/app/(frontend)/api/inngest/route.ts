import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest";
import { labelRuns, labelRunsSweep } from "@/inngest/run-labels";
import { buildTopicMap, dailyTopicMaps } from "@/inngest/topics";
import { errorCameBack } from "@/inngest/error-came-back";
import { crashDigest } from "@/inngest/crash-digest";
import { processSpan, processAlert, dailyRetention } from "@/lib/inngest-functions";

/**
 * Inngest serve route — handles all Inngest lifecycle events
 * (function registration, execution, retries, etc.)
 */
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [processSpan, processAlert, dailyRetention, buildTopicMap, dailyTopicMaps, errorCameBack, crashDigest, labelRuns, labelRunsSweep],
});
