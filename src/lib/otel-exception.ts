interface OtlpAnyValue {
  stringValue?: string;
}

interface OtlpAttribute {
  key: string;
  value: OtlpAnyValue;
}

interface OtlpEvent {
  name: string;
  attributes?: OtlpAttribute[];
}

export interface OtelException {
  type?: string;
  message?: string;
  stacktrace?: string;
}

function stringAttr(attrs: OtlpAttribute[] | undefined, key: string): string | undefined {
  const value = attrs?.find((attr) => attr.key === key)?.value?.stringValue;
  return value ? value : undefined;
}

// The OTel semantic convention records a failure as an event named "exception" carrying
// exception.type, exception.message and exception.stacktrace; the first such event is used.
export function exceptionFromEvents(events: OtlpEvent[] | undefined): OtelException | undefined {
  const event = events?.find((candidate) => candidate.name === "exception");
  if (!event) return undefined;
  const type = stringAttr(event.attributes, "exception.type");
  const message = stringAttr(event.attributes, "exception.message");
  const stacktrace = stringAttr(event.attributes, "exception.stacktrace");
  if (!type && !message && !stacktrace) return undefined;
  return { type, message, stacktrace };
}
