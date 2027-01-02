type Attribute = { key: string; value?: { stringValue?: string; intValue?: string | number } };
type Span = { traceId: string; spanId: string; parentSpanId?: string; name: string; kind: number; status?: { code?: number }; events?: unknown[]; attributes?: Attribute[] };
type ScopeSpans<S> = { scope?: { name?: string }; spans?: S[] };
type ResourceSpans<S> = { resource?: { attributes?: Attribute[] }; scopeSpans?: ScopeSpans<S>[] };
type Store = { exchange: (entries: [string, string][], keys: string[]) => Promise<Map<string, string>>; stored: (traceIds: string[]) => Promise<string[]> };

/** The tracers of web servers, which report every page, file and health check they answer. LiteLLM's proxy adds steps of its own to each. */
const WEB_SCOPE = /^(?:fastapi|litellm|next\.js|opentelemetry\.instrumentation\.(?:fastapi|starlette|asgi|wsgi|flask|django|tornado)|@opentelemetry\/instrumentation-(?:http|express|router|fastify|koa|hapi|connect|nestjs-core))$/;
/** Attributes that only a model, tool or agent step carries. */
const AGENT_ATTRIBUTE = /^(?:gen_ai|ai|llm|openinference|traceloop|uncoil|tool|input|output)\./;
const INTERNAL = 1;
const SERVER = 2;
const ERROR_STATUS = 2;
/** A kept request is in Redis for an hour, so a large one is stored as a run right away instead. */
const MAX_KEPT_CHARS = 2_000;
/** What is kept of a request: what it answered, who asked and which service it was, without its address or headers. */
const KEPT_ATTRIBUTE = /^(?:http\.(?:request\.method|method|route|response\.status_code|status_code)|(?:session|user|enduser)\.id|service\..+|deployment\.environment.*|telemetry\.sdk\..+|host\.name|environment|release)$/;
/** Names every graph has. The address of the request says more. */
const SAYS_NOTHING = new Set(["LangGraph", "RunnableSequence"]);
const RUN_NAME_KEYS = ["uncoil.trace.name", "ai.trace.name"];

/** Says that agent steps of this trace came in an export without its request. */
const stepsKeyOf = (traceId: string) => `${traceId}:steps`;

/** The agent those steps named. */
const agentKeyOf = (traceId: string) => `${traceId}:agent`;

const isWeb = (scope?: { name?: string }) => WEB_SCOPE.test(scope?.name ?? "");
const textOf = (attributes: Attribute[] | undefined, key: string) => {
  const value = attributes?.find((item) => item.key === key)?.value?.stringValue;
  return typeof value === "string" ? value : "";
};
const statusCode = (span: Span) => Number(["http.response.status_code", "http.status_code"].map((key) => span.attributes?.find((item) => item.key === key)?.value?.intValue).find((value) => value !== undefined) ?? 0);

/** A step that only says a web server answered. A failed one, a call to another service and a step with notes on it say more. */
const isPlainAnswer = (scope: { name?: string } | undefined, span: Span) =>
  isWeb(scope) && (span.kind === SERVER || span.kind === INTERNAL) && span.status?.code !== ERROR_STATUS && statusCode(span) < 500
  && !span.events?.length && !span.attributes?.some(({ key }) => AGENT_ATTRIBUTE.test(key));

const keptOf = (attributes: Attribute[] | undefined) => attributes?.filter(({ key }) => KEPT_ATTRIBUTE.test(key));
const keptText = (resource: ResourceSpans<Span>, scope: { name?: string } | undefined, span: Span) =>
  JSON.stringify({ resource: { attributes: keptOf(resource.resource?.attributes) }, scopeSpans: [{ scope: { name: scope?.name }, spans: [{ ...span, attributes: keptOf(span.attributes) }] }] });

/** What an agent step calls its agent. */
function agentNameOf(span: Span): string | undefined {
  const operation = textOf(span.attributes, "gen_ai.operation.name");
  const isAgent = operation === "invoke_agent" || operation === "invoke_workflow" || textOf(span.attributes, "openinference.span.kind") === "AGENT"
    || ["agent", "workflow"].includes(textOf(span.attributes, "traceloop.span.kind")) || textOf(span.attributes, "ai.telemetry.functionId") !== "";
  if (!isAgent) return undefined;
  const given = ["gen_ai.agent.name", "traceloop.entity.name", "ai.telemetry.functionId"].map((key) => textOf(span.attributes, key)).find(Boolean);
  return given ?? (operation ? undefined : span.name);
}

/** The agent of each trace in this export: the one with no other agent around it, the first when there are several. */
function agentNames(resourceSpans: ResourceSpans<Span>[], calls: ReadonlySet<string>) {
  const names = new Map<string, string>();
  const parents = new Map<string, string>();
  const agents = new Map<string, string>();
  for (const resource of resourceSpans) {
    const service = textOf(resource.resource?.attributes, "service.name");
    for (const span of (resource.scopeSpans ?? []).flatMap(({ spans }) => spans ?? [])) {
      const id = `${span.traceId}:${span.spanId}`;
      parents.set(id, `${span.traceId}:${span.parentSpanId ?? ""}`);
      const name = agentNameOf(span);
      if (name) agents.set(id, name);
      // A voice call is named after its service, like one that no web request started.
      if (calls.has(span.traceId) && service && service !== "pipecat" && !service.startsWith("unknown_service")) names.set(span.traceId, service);
    }
  }
  for (const [id, name] of agents) {
    const seen = new Set([id]);
    let parent = parents.get(id);
    while (parent && !seen.has(parent) && !agents.has(parent)) { seen.add(parent); parent = parents.get(parent); }
    const traceId = id.slice(0, id.lastIndexOf(":"));
    if (!(parent && agents.has(parent)) && !names.has(traceId) && !SAYS_NOTHING.has(name)) names.set(traceId, name);
  }
  return names;
}

/**
 * Web servers send a trace for every request, and one without an agent, model or tool step is no run. Such a request is
 * kept aside. An agent can also go on after the answer, and then its steps come later: the request is added to them, so
 * the run still has its outermost step. A run inside a request is named after its agent.
 *
 * Returns the traces a kept request was added to. Without the store a request is stored as a run, and steps that may
 * belong to a kept request throw, so the export is sent again.
 */
export async function readWebRequests<S extends Span, T extends ResourceSpans<S>>(resourceSpans: T[], calls: ReadonlySet<string>, store: Store): Promise<{ resourceSpans: T[]; joined: Set<string> }> {
  const requests = new Map<string, string>();
  const withRoot = new Set<string>();
  const busy = new Set<string>();
  for (const resource of resourceSpans) for (const { scope, spans } of resource.scopeSpans ?? []) for (const span of spans ?? []) {
    // One request is kept per trace, so a trace with two of them is stored.
    if (!isPlainAnswer(scope, span) || (!span.parentSpanId && withRoot.has(span.traceId))) busy.add(span.traceId);
    if (span.parentSpanId) continue;
    withRoot.add(span.traceId);
    if (isWeb(scope)) requests.set(span.traceId, keptText(resource, scope, span));
  }

  const aside = [...requests].filter(([traceId, text]) => !busy.has(traceId) && text.length <= MAX_KEPT_CHARS);
  const open = [...busy].filter((traceId) => !withRoot.has(traceId));
  const names = agentNames(resourceSpans, calls);
  let running = new Set<string>();
  try {
    // A run that has steps from an earlier export needs its request to end.
    if (aside.length > 0) running = new Set(await store.stored(aside.map(([traceId]) => traceId)));
  } catch (error) {
    console.error("Web requests were stored as runs:", error);
    running = new Set(aside.map(([traceId]) => traceId));
  }
  const idle = aside.filter(([traceId]) => !running.has(traceId));
  const unnamed = [...requests.keys(), ...open].filter((traceId) => !names.has(traceId));
  let saved = new Map<string, string>();
  try {
    // The request and the steps can arrive at the same time. Both sides write before they read, so at least one sees the other.
    saved = await store.exchange(
      [...idle, ...open.flatMap((traceId): [string, string][] => [[stepsKeyOf(traceId), "1"], ...(names.has(traceId) ? [[agentKeyOf(traceId), names.get(traceId)!] as [string, string]] : [])])],
      [...idle.flatMap(([traceId]) => [traceId, stepsKeyOf(traceId)]), ...open, ...unnamed.map(agentKeyOf)],
    );
  } catch (error) {
    // These steps may belong to a request that was kept aside, and storing them without it would leave their run open.
    if (open.length > 0) throw error;
    console.error("Web requests were stored as runs:", error);
  }
  for (const traceId of unnamed) {
    const name = saved.get(agentKeyOf(traceId));
    if (name) names.set(traceId, name);
  }
  const dropped = new Set(idle.flatMap(([traceId]) => (saved.has(traceId) && !saved.has(stepsKeyOf(traceId)) ? [traceId] : [])));
  const joined = new Set(open.filter((traceId) => saved.has(traceId)));
  const all = [
    ...resourceSpans.map((resource) => dropped.size === 0 ? resource : {
      ...resource, scopeSpans: resource.scopeSpans?.map((scope) => ({ ...scope, spans: scope.spans?.filter((span) => !dropped.has(span.traceId)) })),
    }),
    ...[...joined].map((traceId) => JSON.parse(saved.get(traceId)!) as T),
  ];

  const named = (scope: ScopeSpans<S>, span: S): S => {
    const name = !span.parentSpanId && span.kind === SERVER && isWeb(scope.scope) ? names.get(span.traceId) : undefined;
    if (!name || RUN_NAME_KEYS.some((key) => textOf(span.attributes, key))) return span;
    return { ...span, attributes: [...(span.attributes ?? []), { key: "uncoil.trace.name", value: { stringValue: name } }] };
  };
  return { joined, resourceSpans: names.size === 0 ? all : all.map((resource) => ({ ...resource, scopeSpans: resource.scopeSpans?.map((scope) => ({ ...scope, spans: scope.spans?.map((span) => named(scope, span)) })) })) };
}
