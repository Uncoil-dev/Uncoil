import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { redactError, redactErrorText, redactPayload } from "@/lib/redaction";
import { failedOrTimedOut } from "@/lib/step-fix";

export type ErrorText = { spanType: string; timedOut?: boolean; errorType?: string; errorMessage?: string; stackTrace?: string; output?: string };
type ListText = { inputPreview?: string; outputPreview?: string; firstErrorMessage?: string; evidence?: string };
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

function cleanStep<T extends ErrorText>(span: T, rules?: string[]): T {
  if (!failedOrTimedOut(span) && !span.errorMessage && !span.stackTrace) return span;
  const { errorType = "", errorMessage = "", stackTrace = "" } = span;
  const hidden = redactError({ errorType, errorMessage, stackTrace }, rules);
  // SDKs repeat the error as the failed step's output.
  const output = span.output ? redactPayload(span.output, rules) : span.output;
  const same = hidden.errorType === errorType && hidden.errorMessage === errorMessage && hidden.stackTrace === stackTrace && output === span.output;
  return same ? span : { ...span, ...hidden, output };
}

function cleanRow<T extends ListText>(row: T, rules?: string[]): T {
  const next = { ...row };
  if (row.inputPreview) next.inputPreview = redactPayload(row.inputPreview, rules);
  if (row.outputPreview) next.outputPreview = redactPayload(row.outputPreview, rules);
  if (row.firstErrorMessage) next.firstErrorMessage = redactErrorText(row.firstErrorMessage, rules);
  if (row.evidence) next.evidence = redactErrorText(row.evidence, rules);
  const same = next.evidence === row.evidence && next.inputPreview === row.inputPreview && next.outputPreview === row.outputPreview && next.firstErrorMessage === row.firstErrorMessage;
  return same ? row : next;
}

/** The project is only looked up when there is something to hide. A project that turned hiding off sees its text as sent. */
async function hide<T>(projectId: string, items: T[], clean: (item: T, rules?: string[]) => T): Promise<T[]> {
  const hidden = items.map((item) => clean(item));
  if (hidden.every((item, index) => item === items[index])) return items;
  const { enabled, rules } = await privacyOf(projectId);
  if (!enabled) return items;
  return rules?.length ? items.map((item) => clean(item, rules)) : hidden;
}

/**
 * Hides secrets in the errors, and the outputs, of failed steps that were stored before errors were cleaned on arrival.
 * What is stored stays as it is. Other steps are left alone, because cleaning every payload on each read of a large run
 * is slow.
 */
export function hideErrorSecrets<T extends ErrorText>(projectId: string, spans: T[]): Promise<T[]> {
  return hide(projectId, spans, cleanStep);
}

/** Hides secrets in the shortened input, output and first error that the trace list shows. */
export function hideListSecrets<T extends ListText>(projectId: string, rows: T[]): Promise<T[]> {
  return hide(projectId, rows, cleanRow);
}
