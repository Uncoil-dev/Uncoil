import { labelRuns, labelRunsSweep } from "@/inngest/run-labels";
import { buildTopicMap, dailyTopicMaps } from "@/inngest/topics";
import { errorCameBack } from "@/inngest/error-came-back";
import { crashDigest } from "@/inngest/crash-digest";
import { processSpan, processAlert, dailyRetention, matchAiCheckLevelsNightly } from "@/lib/inngest-functions";

/**
 * Every background job the app serves at /api/inngest. The Inngest server only runs jobs from
 * this list, so a job missing here never runs. Tests pin the ids and check that every job a
 * module defines is listed.
 */
export const inngestFunctions = [
  processSpan,
  processAlert,
  dailyRetention,
  matchAiCheckLevelsNightly,
  buildTopicMap,
  dailyTopicMaps,
  errorCameBack,
  crashDigest,
  labelRuns,
  labelRunsSweep,
];
