"""Optional OpenAI Agents SDK tracing processor."""
import threading
try:
    from agents.tracing import TracingProcessor
except ImportError as error:
    raise ImportError("Install uncoil-sdk[openai-agents] to use OpenAI Agents tracing") from error
from .integrations import Observation, _dict


def _plain(value):
    """Turn pydantic models and lists of them into plain data the span payload can serialise."""
    if isinstance(value, (list, tuple)): return [_plain(item) for item in value]
    return _dict(value) or value


class UncoilTracingProcessor(TracingProcessor):
    """Records each Agents SDK trace as one run, with agents, tool calls, handoffs and model calls as steps."""

    def __init__(self, **options):
        self.options = options
        self.steps = {}
        self.lock = threading.RLock()

    def _observe(self, trace_id, span_id, parent_id, kind, name, model="", input_data=None):
        scope = dict(run_id=trace_id, span_id=span_id, parent_span_id=parent_id, root=parent_id is None, type=kind, name=name)
        with self.lock: self.steps[span_id] = Observation("openai-agents", model, input_data, self.options, scope)

    def on_trace_start(self, trace):
        self._observe(trace.trace_id, trace.trace_id, None, "agent", trace.name)

    def on_trace_end(self, trace):
        with self.lock: root = self.steps.pop(trace.trace_id, None)
        if root: root.finish()

    def on_span_start(self, span):
        data, kind = span.span_data, span.span_data.type
        if kind not in ("agent", "function", "generation", "response", "handoff"): return
        name = getattr(data, "name", None) or kind
        if kind == "handoff": name = "handoff: %s -> %s" % (data.from_agent, data.to_agent)
        model = getattr(data, "model", None) or ""
        step = {"agent": "agent", "function": "tool_call", "handoff": "tool_call"}.get(kind, "llm_call")
        self._observe(span.trace_id, span.span_id, span.parent_id or span.trace_id, step, name if step != "llm_call" else model or kind, model, _plain(getattr(data, "input", None)))

    def on_span_end(self, span):
        with self.lock: step = self.steps.pop(span.span_id, None)
        if not step: return
        data = span.span_data
        response = getattr(data, "response", None)
        usage = getattr(data, "usage", None) or (_dict(getattr(response, "usage", None)) or None)
        if usage: step.usage(usage, getattr(response, "model", None))
        elif getattr(response, "model", None): step.data["modelId"] = response.model
        output = _plain(getattr(data, "output", None) if response is None else getattr(response, "output", None))
        if span.span_data.type == "agent":
            step.data["metadata"].update({key: getattr(data, key) for key in ("handoffs", "tools", "output_type") if getattr(data, key, None)})
        failure = span.error
        step.finish(output, RuntimeError(failure.get("message") or "Agent step failed") if failure else None)

    def shutdown(self): self.steps.clear()

    def force_flush(self): pass
