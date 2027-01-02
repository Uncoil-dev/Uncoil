type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const objectsOf = (value: unknown) => (Array.isArray(value) ? value.filter(isObject) : []);
const textOf = (value: unknown) => (typeof value === "string" ? value : value === undefined || value === null ? "" : JSON.stringify(value));
const idOf = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/** 2100 in nanoseconds. A later time is a broken clock or a wrong unit, and storage cannot hold it. */
const LATEST_NANO = Date.UTC(2100, 0, 1) * 1_000_000;
function timeOf(value: unknown) {
  const nano = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  return nano > 0 && nano < LATEST_NANO ? (value as string | number) : undefined;
}

/** Values nested deeper than this overflow the stack when they are written. The protobuf reader stops at 32. */
const MAX_DEPTH = 64;

/** One typed value as the protocol defines it. Unset and null fields are left out, and text sent as another type becomes text. */
function cleanValue(value: unknown, depth = 0): Json {
  if (depth > MAX_DEPTH) throw new Error("Value is nested too deeply");
  if (!isObject(value)) return value === undefined || value === null ? {} : { stringValue: textOf(value) };
  const clean: Json = {};
  for (const [kind, held] of Object.entries(value)) {
    if (held === undefined || held === null) continue;
    if (kind === "stringValue") clean[kind] = textOf(held);
    else if (kind === "arrayValue") clean[kind] = { values: isObject(held) && Array.isArray(held.values) ? held.values.map((item) => cleanValue(item, depth + 1)) : [] };
    else if (kind === "kvlistValue") clean[kind] = { values: cleanAttributes(isObject(held) ? held.values : [], depth + 1) };
    else if (typeof held === "object") clean.stringValue = textOf(held);
    else clean[kind] = held;
  }
  return clean;
}

/** A plain object instead of a list is read as names and values, so a hand-written exporter keeps its attributes. */
function cleanAttributes(attributes: unknown, depth = 0): Json[] {
  const list = isObject(attributes) ? Object.entries(attributes).map(([key, value]) => ({ key, value })) : objectsOf(attributes);
  return list.flatMap((attribute) => (typeof attribute.key === "string" ? [{ key: attribute.key, value: cleanValue(attribute.value, depth) }] : []));
}

const withAttributes = (holder: Json) => ({ ...holder, attributes: cleanAttributes(holder.attributes) });

/** What every step of a group shares. An attribute nested too deeply is left out alone, or it would take all those steps with it. */
function cleanResource(resource: Json): Json {
  const { attributes } = resource;
  const each = isObject(attributes) ? Object.entries(attributes).map(([key, value]) => ({ key, value })) : objectsOf(attributes);
  return { ...resource, attributes: each.flatMap((attribute) => {
    try {
      return cleanAttributes([attribute]);
    } catch {
      return [];
    }
  }) };
}

/** The step with every field in the type the protocol gives it, or null when it cannot be stored: no ids, or values nested without end. */
function cleanSpan(span: unknown): Json | null {
  try {
    return isObject(span) ? typedSpan(span) : null;
  } catch {
    return null;
  }
}

function typedSpan(span: Json): Json | null {
  const traceId = idOf(span.traceId);
  const spanId = idOf(span.spanId);
  if (!traceId || !spanId) return null;
  return {
    ...withAttributes(span),
    traceId, spanId, parentSpanId: idOf(span.parentSpanId), name: textOf(span.name),
    startTimeUnixNano: timeOf(span.startTimeUnixNano), endTimeUnixNano: timeOf(span.endTimeUnixNano),
    events: objectsOf(span.events).map(withAttributes),
    status: isObject(span.status) ? { ...span.status, message: textOf(span.status.message) } : undefined,
  };
}

/**
 * Puts the odd values of an export right before anything reads it, so one badly formed step cannot fail the whole export.
 * A step that cannot be stored, such as one without a trace id or span id, is left out and counted in `dropped`.
 */
export function withoutOddValues<T>(resourceSpans: unknown[]): { resourceSpans: T[]; dropped: number } {
  let dropped = 0;
  const cleaned = objectsOf(resourceSpans).map((resource) => ({
    ...resource,
    resource: isObject(resource.resource) ? cleanResource(resource.resource) : undefined,
    scopeSpans: objectsOf(resource.scopeSpans).map((scope) => ({
      ...scope,
      scope: isObject(scope.scope) ? { ...scope.scope, name: textOf(scope.scope.name) } : undefined,
      spans: (Array.isArray(scope.spans) ? scope.spans : []).flatMap((span) => {
        const clean = cleanSpan(span);
        if (!clean) dropped++;
        return clean ? [clean] : [];
      }),
    })),
  }));
  return { resourceSpans: cleaned as T[], dropped };
}
