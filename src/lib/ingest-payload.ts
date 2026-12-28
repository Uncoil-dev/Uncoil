/** Shape and validation of one span posted to /api/ingest. */
export type SpanPayload = {
  spanId: string;
  runId: string;
  spanType: string;
  createdAt: string;
  latencyMs: number;
  input?: unknown;
  output?: unknown;
  attachments?: unknown[];
  /** Null is what NaN and Infinity turn into in JSON: the sender had a cost, but not a usable one. */
  costUsd?: number | null;
  modelId?: string;
  toolName?: string;
  metadata?: Record<string, unknown>;
  parentSpanId?: string;
  sessionId?: string;
  endUserId?: string;
  environment?: string;
  release?: string;
  tags?: string[];
  traceName?: string;
  inputTokens?: number;
  outputTokens?: number;
  ttftMs?: number;
  retryCount?: number;
  errorType?: string;
  errorMessage?: string;
  isStreamChunk?: boolean;
  streamSequence?: number;
  streamFinal?: boolean;
  payloadFormat?: string;
  stackTrace?: string;
  timedOut?: boolean;
  timeoutMs?: number;
  promptVersionId?: string;
  deploymentId?: string;
};

/** The step type and id ending the SDK gives its note about a step that started and has not finished. */
export const UNFINISHED_TYPE = "unfinished";
const UNFINISHED_SUFFIX = `:${UNFINISHED_TYPE}`;
const MAX_NOTE_LENGTH = 500;

/** True for the SDK's note about a step that is still open. It is no step of its own: it is not billed or counted. */
export function isUnfinishedNote(span: { spanId: string; spanType: string }) {
  return span.spanType === UNFINISHED_TYPE && span.spanId.endsWith(UNFINISHED_SUFFIX);
}

/** The note without anything a real step would carry, so content and cost cannot be stored for free under its name. */
export function noteOnly(note: SpanPayload): SpanPayload {
  const { spanId, runId, spanType, createdAt, latencyMs, parentSpanId, sessionId, endUserId, environment, release, tags } = note;
  const short = (value: unknown) => typeof value === "string" ? value.slice(0, MAX_NOTE_LENGTH) : undefined;
  return {
    spanId, runId, spanType, createdAt, latencyMs, parentSpanId, sessionId, endUserId, environment, release, tags,
    toolName: short(note.toolName), traceName: short(note.traceName), input: "", output: short(note.output) ?? "", metadata: { stepType: short(note.metadata?.stepType) ?? "" },
  };
}

/** Leaves out each note whose step has arrived since. */
export function withoutFinishedNotes<T extends { spanId: string; spanType: string }>(spans: T[]): T[] {
  const ids = new Set(spans.map((span) => span.spanId));
  return spans.filter((span) => !isUnfinishedNote(span) || !ids.has(span.spanId.slice(0, -UNFINISHED_SUFFIX.length)));
}

const MAX_ID_LENGTH = 200;
const MAX_METADATA_KEYS = 100;
const MAX_DEPLOYMENT_ID_LENGTH = 128;

function isIsoString(value: string) {
  return !Number.isNaN(Date.parse(value));
}

export function validatePayload(body: Record<string, unknown>):
  | { ok: true; payload: SpanPayload }
  | { ok: false; error: string } {
  const hasInputOrOutput = body.input !== undefined || body.output !== undefined || body.attachments !== undefined;

  if (typeof body.spanId !== "string") {
    return { ok: false, error: "spanId must be a string" };
  }
  if (body.spanId.length < 1 || body.spanId.length > MAX_ID_LENGTH) {
    return { ok: false, error: `spanId must be 1 to ${MAX_ID_LENGTH} characters` };
  }
  if (typeof body.runId !== "string") {
    return { ok: false, error: "runId must be a string" };
  }
  if (body.runId.length < 1 || body.runId.length > MAX_ID_LENGTH) {
    return { ok: false, error: `runId must be 1 to ${MAX_ID_LENGTH} characters` };
  }
  if (typeof body.spanType !== "string") {
    return { ok: false, error: "spanType must be a string" };
  }
  if (typeof body.createdAt !== "string" || !isIsoString(body.createdAt)) {
    return { ok: false, error: "createdAt must be an ISO string" };
  }
  if (!Number.isFinite(body.latencyMs) || (body.latencyMs as number) < 0) {
    return { ok: false, error: "latencyMs must be a non-negative number" };
  }
  if (!hasInputOrOutput) {
    return { ok: false, error: "input, output or attachments is required: none was sent. Add the step's prompt or arguments as input and its result as output." };
  }

  if (body.costUsd !== undefined && body.costUsd !== null && (!Number.isFinite(body.costUsd) || (body.costUsd as number) < 0)) {
    return { ok: false, error: "costUsd must be a non-negative number" };
  }
  if (body.modelId !== undefined && typeof body.modelId !== "string") {
    return { ok: false, error: "modelId must be a string" };
  }
  if (body.toolName !== undefined && typeof body.toolName !== "string") {
    return { ok: false, error: "toolName must be a string" };
  }
  if (body.parentSpanId !== undefined && typeof body.parentSpanId !== "string") {
    return { ok: false, error: "parentSpanId must be a string" };
  }
  if (typeof body.parentSpanId === "string" && body.parentSpanId.length > MAX_ID_LENGTH) {
    return { ok: false, error: `parentSpanId must be at most ${MAX_ID_LENGTH} characters` };
  }
  for (const key of ["sessionId", "endUserId", "environment", "release", "traceName"] as const) {
    if (body[key] !== undefined && typeof body[key] !== "string") {
      return { ok: false, error: `${key} must be a string` };
    }
  }
  if (body.tags !== undefined && (!Array.isArray(body.tags) || body.tags.some((tag) => typeof tag !== "string"))) {
    return { ok: false, error: "tags must be an array of strings" };
  }
  if (body.tags !== undefined && (body.tags.length > 20 || body.tags.some((tag) => tag.length > 64))) {
    return { ok: false, error: "tags must have at most 20 entries of up to 64 characters" };
  }
  if (body.attachments !== undefined && !Array.isArray(body.attachments)) {
    return { ok: false, error: "attachments must be an array" };
  }
  for (const key of ["inputTokens", "outputTokens", "ttftMs", "retryCount", "streamSequence"] as const) {
    if (body[key] !== undefined && (!Number.isFinite(body[key]) || (body[key] as number) < 0)) {
      return { ok: false, error: `${key} must be a non-negative number` };
    }
  }
  for (const key of ["errorType", "errorMessage", "payloadFormat", "stackTrace"] as const) {
    if (body[key] !== undefined && typeof body[key] !== "string") {
      return { ok: false, error: `${key} must be a string` };
    }
  }
  for (const key of ["isStreamChunk", "streamFinal", "timedOut"] as const) {
    if (body[key] !== undefined && typeof body[key] !== "boolean") {
      return { ok: false, error: `${key} must be a boolean` };
    }
  }
  if (body.timeoutMs !== undefined && (!Number.isFinite(body.timeoutMs) || (body.timeoutMs as number) < 0)) {
    return { ok: false, error: "timeoutMs must be a non-negative number" };
  }
  if (body.promptVersionId !== undefined && typeof body.promptVersionId !== "string") {
    return { ok: false, error: "promptVersionId must be a string" };
  }
  if (
    body.metadata !== undefined &&
    (typeof body.metadata !== "object" || body.metadata === null || Array.isArray(body.metadata))
  ) {
    return { ok: false, error: "metadata must be an object" };
  }

  if (
    body.deploymentId !== undefined &&
    (typeof body.deploymentId !== "string" || body.deploymentId.length > MAX_DEPLOYMENT_ID_LENGTH)
  ) {
    return { ok: false, error: `deploymentId must be a string of at most ${MAX_DEPLOYMENT_ID_LENGTH} characters` };
  }

  // Redaction and storage serialize these fields; nesting deep enough to overflow the stack would otherwise surface as a 500.
  for (const key of ["input", "output", "attachments", "metadata"] as const) {
    try {
      JSON.stringify(body[key]);
    } catch {
      return { ok: false, error: `${key} is nested too deeply to store; flatten it or send it as a string` };
    }
  }

  // Both SDKs send deploymentId as a top-level field; storage keeps metadata, so it is folded in first (surviving the key cap) unless metadata sets its own.
  if (typeof body.deploymentId === "string" && (body.metadata as Record<string, unknown> | undefined)?.deploymentId === undefined) {
    body.metadata = { deploymentId: body.deploymentId, ...(body.metadata as Record<string, unknown> | undefined) };
  }

  // Extra metadata keys are dropped (first keys kept) so an over-cap span is still stored; a marker records the trim.
  if (body.metadata !== undefined) {
    const entries = Object.entries(body.metadata as Record<string, unknown>);
    if (entries.length > MAX_METADATA_KEYS) {
      body.metadata = {
        ...Object.fromEntries(entries.slice(0, MAX_METADATA_KEYS)),
        "uncoil.metadata_truncated": entries.length - MAX_METADATA_KEYS,
      };
    }
  }

  // Run start and end times are compared as text downstream, which only orders instants correctly in one format.
  return { ok: true, payload: { ...(body as SpanPayload), createdAt: new Date(body.createdAt as string).toISOString() } };
}
