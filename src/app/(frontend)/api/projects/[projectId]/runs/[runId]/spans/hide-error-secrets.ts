import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { redactError, redactPayload } from "@/lib/redaction";

export type ErrorText = { errorType?: string; errorMessage?: string; stackTrace?: string; output?: string };
type Privacy = { enabled: boolean; rules?: string[] };

// An open run is read every few seconds, so the project's choice is kept for a minute.
const KEEP_MS = 60_000;
const MAX_PROJECTS = 1_000;
const known = new Map<string, { until: number; privacy: Privacy }>();

async function privacyOf(projectId: string): Promise<Privacy> {
  const held = known.get(projectId);
  if (held && held.until > Date.now()) return held.privacy;
  try {
    const project = await (await getAuthedConvexClient()).query(api.projects.getProjectById, { projectId: projectId as Id<"projects"> });
    if (!project) return { enabled: true };
    const privacy = { enabled: project.redactionEnabled !== false, rules: project.redactionRules };
    if (known.size >= MAX_PROJECTS) known.delete(known.keys().next().value!);
    known.set(projectId, { until: Date.now() + KEEP_MS, privacy });
    return privacy;
  } catch {
    // Hidden text can be read again on the next load; a shown secret cannot be taken back.
    return { enabled: true };
  }
}

function clean<T extends ErrorText>(span: T, rules?: string[]): T {
  if (!span.errorType && !span.errorMessage && !span.stackTrace) return span;
  const { errorType = "", errorMessage = "", stackTrace = "" } = span;
  const hidden = redactError({ errorType, errorMessage, stackTrace }, rules);
  // SDKs repeat the error as the failed step's output.
  const output = span.output ? redactPayload(span.output, rules) : span.output;
  const same = hidden.errorType === errorType && hidden.errorMessage === errorMessage && hidden.stackTrace === stackTrace && output === span.output;
  return same ? span : { ...span, ...hidden, output };
}

/**
 * Hides secrets in the errors, and the outputs, of failed steps that were stored before errors were cleaned on arrival.
 * What is stored stays as it is. Other steps are left alone, because cleaning every payload on each read of a large run
 * is slow. A project that turned hiding off sees its errors as sent. The project is only looked up when there is
 * something to hide.
 */
export async function hideErrorSecrets<T extends ErrorText>(projectId: string, spans: T[]): Promise<T[]> {
  const hidden = spans.map((span) => clean(span));
  if (hidden.every((span, index) => span === spans[index])) return spans;
  const { enabled, rules } = await privacyOf(projectId);
  if (!enabled) return spans;
  return rules?.length ? spans.map((span) => clean(span, rules)) : hidden;
}
