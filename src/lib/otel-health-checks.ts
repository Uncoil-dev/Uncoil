/** LiteLLM's proxy answers load balancers and Kubernetes probes on these addresses, and traces each one like a request. */
const PROBE_ROUTES = new Set(["/health/liveliness", "/health/liveness", "/health/readiness"]);

/** Attributes that only a model, tool or agent step carries. */
const AGENT_ATTRIBUTE = /^(?:gen_ai|ai|llm|openinference|traceloop|uncoil|tool|input|output)\./;

/** The proxy's own steps name the Python function that ran, e.g. "litellm.proxy.health_endpoints._health_endpoints.health_liveliness". */
const PROXY_FUNCTION = "litellm.proxy.";

const SERVER_KIND = 2;

type Span = { traceId: string; parentSpanId?: string; kind: number; attributes?: { key: string; value?: { stringValue?: string } }[] };
type ResourceSpans = { scopeSpans?: { spans?: Span[] }[] };

const isProxyStep = (span: Span) =>
  span.attributes?.some((attr) => attr.key === "code.function.name" && typeof attr.value?.stringValue === "string" && attr.value.stringValue.startsWith(PROXY_FUNCTION)) ?? false;

function isProbeRequest(span: Span): boolean {
  if (span.parentSpanId || span.kind !== SERVER_KIND) return false;
  // Current names first, then the ones older OpenTelemetry versions use.
  const text = (...keys: string[]) => keys.map((key) => span.attributes?.find((attr) => attr.key === key)?.value?.stringValue).find((value) => typeof value === "string" && value) ?? "";
  const method = text("http.request.method", "http.method").toUpperCase();
  const route = text("http.route", "url.path", "http.target").split("?")[0].replace(/\/$/, "");
  return (method === "GET" || method === "HEAD") && PROBE_ROUTES.has(route);
}

/**
 * Takes out the traces of health checks, which would otherwise each become a run and count toward the plan.
 * A trace is left out only when its first span is a read of one of the probe addresses, one of its steps ran inside the LiteLLM
 * proxy, and nothing in it is an agent step. Other services use the same addresses, and their traces are kept.
 */
export function withoutHealthChecks<T extends ResourceSpans>(resourceSpans: T[]): T[] {
  const spans = resourceSpans.flatMap((resource) => (resource.scopeSpans ?? []).flatMap((scope) => scope.spans ?? []));
  const fromProxy = new Set(spans.filter(isProxyStep).map((span) => span.traceId));
  const probes = new Set(spans.filter((span) => fromProxy.has(span.traceId) && isProbeRequest(span)).map((span) => span.traceId));
  if (probes.size === 0) return resourceSpans;
  for (const span of spans) {
    if (probes.has(span.traceId) && span.attributes?.some((attr) => AGENT_ATTRIBUTE.test(attr.key))) probes.delete(span.traceId);
  }
  return resourceSpans.map((resource) => ({
    ...resource,
    scopeSpans: resource.scopeSpans?.map((scope) => ({ ...scope, spans: scope.spans?.filter((span) => !probes.has(span.traceId)) })),
  }));
}
