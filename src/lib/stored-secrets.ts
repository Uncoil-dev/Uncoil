import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { redactErrorText, redactPayload } from "@/lib/redaction";
import { failedOrTimedOut } from "@/lib/step-fix";

export type ErrorText = { spanType: string; timedOut?: boolean; errorType?: string; errorMessage?: string; stackTrace?: string; output?: string };
type ListText = { inputPreview?: string; outputPreview?: string; firstErrorMessage?: string; evidence?: string };

// An open run is read every few seconds, so the project's choice is kept for a minute.
const KEEP_MS = 60_000;
const MAX_PROJECTS = 1_000;
const known = new Map<string, { until: number; hides: boolean }>();

async function hidesSecrets(projectId: string): Promise<boolean> {
  const held = known.get(projectId);
  if (held && held.until > Date.now()) return held.hides;
  try {
    // Loaded here because it needs the server settings as soon as it is imported, and the numbers of the All projects page are also read without them.
    const { getAuthedConvexClient } = await import("@/lib/convex-server");
    const project = await (await getAuthedConvexClient()).query(api.projects.getProjectById, { projectId: projectId as Id<"projects"> });
    if (!project) return true;
    const hides = project.redactionEnabled !== false && (!project.redactionRules?.length || project.redactionRules.includes("api_key"));
    if (known.size >= MAX_PROJECTS) known.delete(known.keys().next().value!);
    known.set(projectId, { until: Date.now() + KEEP_MS, hides });
    return hides;
  } catch {
    // Hidden text can be read again on the next load; a shown secret cannot be taken back.
    return true;
  }
}

const cleanPayload = (text: string) => redactPayload(text, ["api_key"]);
const cleanError = (text: string) => redactErrorText(text);

/** Returns the same object when nothing in it was hidden. */
function cleanFields<T extends object>(item: T, cleaners: Partial<Record<keyof T, (text: string) => string>>): T {
  let next = item;
  for (const key of Object.keys(cleaners) as (keyof T)[]) {
    const value = item[key];
    if (typeof value !== "string" || !value) continue;
    const clean = cleaners[key]!(value);
    if (clean !== value) next = { ...next, [key]: clean };
  }
  return next;
}

/** The project is only looked up when there is something to hide. A project that turned hiding off sees its text as sent. */
async function hide<T>(projectId: string, items: T[], clean: (item: T) => T): Promise<T[]> {
  const hidden = items.map(clean);
  return hidden.some((item, index) => item !== items[index]) && await hidesSecrets(projectId) ? hidden : items;
}

/**
 * Hides secrets in the errors, and the outputs, of failed steps that were stored before errors were cleaned on arrival.
 * SDKs repeat the error as the failed step's output. What is stored stays as it is, and other steps are left alone,
 * because cleaning every payload on each read of a large run is slow.
 */
export function hideErrorSecrets<T extends ErrorText>(projectId: string, spans: T[]): Promise<T[]> {
  return hide(projectId, spans, (span) => failedOrTimedOut(span) || span.errorMessage || span.stackTrace
    ? cleanFields<ErrorText>(span, { errorType: cleanError, errorMessage: cleanError, stackTrace: cleanError, output: cleanPayload }) as T
    : span);
}

/** Hides secrets in what lists of runs show: the shortened input and output, the first error, and the reason a run failed. */
export function hideListSecrets<T extends ListText>(projectId: string, rows: T[]): Promise<T[]> {
  return hide(projectId, rows, (row) => cleanFields<ListText>(row, { inputPreview: cleanPayload, outputPreview: cleanPayload, firstErrorMessage: cleanError, evidence: cleanError }) as T);
}

/** Hides secrets in the message and the example of an error group. */
export function hideGroupSecrets<T extends { message: string; sample: string }>(projectId: string, groups: T[]): Promise<T[]> {
  return hide(projectId, groups, (group) => cleanFields<{ message: string; sample: string }>(group, { message: cleanError, sample: cleanError }) as T);
}
