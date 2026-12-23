"""Optional OpenAI Agents SDK tracing processor."""
import re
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


def _failure_text(failure):
    """The SDK keeps a generic message ("Error running tool") and puts the real cause under data.error; show both."""
    message = failure.get("message") or "Agent step failed"
    cause = (failure.get("data") or {}).get("error") if isinstance(failure.get("data"), dict) else None
    return f"{message}: {cause}" if cause and str(cause) not in message else message


def _hides_cause(failure):
    """Without its real cause, every failure of every tool reads the same, so the text cannot show a repeat."""
    cause = (failure.get("data") or {}).get("error") if isinstance(failure.get("data"), dict) else None
    return not cause or re.search(r"\bredacted\b", str(cause), re.I) is not None


class UncoilTracingProcessor(TracingProcessor):
    """Records each Agents SDK trace as one run, with agents, tool calls, handoffs and model calls as steps."""

    def __init__(self, **options):
        self.options = options
        self.steps = {}
        # Span types the processor does not record (newer SDKs add "task" and "turn" levels) map to their parent, so
        # recorded steps never point at a parent that was not sent.
        self.skipped = {}
        # Per trace: the identity fields every step of that run carries.
        self.identity = {}
        self.lock = threading.RLock()

    def _observe(self, trace_id, span_id, parent_id, kind, name, model="", input_data=None):
        scope = dict(run_id=trace_id, span_id=span_id, parent_span_id=parent_id, root=parent_id is None, type=kind, name=name, report_only=True, late_input=True)
        step = Observation("openai-agents", model, input_data, self.options, scope)
        with self.lock:
            step.data.update(self.identity.get(trace_id, {}))
            self.steps[span_id] = step

    def on_trace_start(self, trace):
        fields = {}
        if getattr(trace, "group_id", None): fields["sessionId"] = str(trace.group_id)
        meta = getattr(trace, "metadata", None) or {}
        user = meta.get("end_user_id") or meta.get("user_id")
        if user: fields["endUserId"] = str(user)
        with self.lock: self.identity[trace.trace_id] = fields
        self._observe(trace.trace_id, trace.trace_id, None, "agent", trace.name)

    def on_trace_end(self, trace):
        with self.lock:
            root = self.steps.pop(trace.trace_id, None)
            self.identity.pop(trace.trace_id, None)
        if root: root.finish()

    def on_span_start(self, span):
        data, kind = span.span_data, span.span_data.type
        if kind not in ("agent", "function", "generation", "response", "handoff"):
            with self.lock: self.skipped[span.span_id] = span.parent_id
            return
        name = getattr(data, "name", None) or kind
        if kind == "handoff": name = "handoff: %s -> %s" % (data.from_agent, data.to_agent)
        model = getattr(data, "model", None) or ""
        step = {"agent": "agent", "function": "tool_call", "handoff": "tool_call"}.get(kind, "llm_call")
        parent = span.parent_id
        with self.lock:
            while parent in self.skipped: parent = self.skipped[parent]
        self._observe(span.trace_id, span.span_id, parent or span.trace_id, step, name if step != "llm_call" else model or kind, model, _plain(getattr(data, "input", None)))

    def on_span_end(self, span):
        with self.lock:
            step = self.steps.pop(span.span_id, None)
            self.skipped.pop(span.span_id, None)
        if not step: return
        data = span.span_data
        # Tool spans get their arguments after they start, so read the input again when the step ends.
        if step.data.get("input") in (None, "", []) and getattr(data, "input", None): step.data["input"] = _plain(data.input)
        response = getattr(data, "response", None)
        usage = getattr(data, "usage", None) or (_dict(getattr(response, "usage", None)) or None)
        if usage: step.usage(usage, getattr(response, "model", None))
        elif getattr(response, "model", None): step.data["modelId"] = response.model
        output = _plain(getattr(data, "output", None) if response is None else getattr(response, "output", None))
        if span.span_data.type == "agent":
            step.data["metadata"].update({key: getattr(data, key) for key in ("handoffs", "tools", "output_type") if getattr(data, key, None)})
        failure = span.error
        # The SDK leaves the input empty when sensitive data is off; a call without arguments has "{}".
        step.guard_step.input = _plain(getattr(data, "input", None)) or None
        step.finish(output, RuntimeError(_failure_text(failure)) if failure else None, vague_error=bool(failure) and _hides_cause(failure))

    def shutdown(self):
        self.steps.clear(); self.skipped.clear(); self.identity.clear()

    def force_flush(self): pass
