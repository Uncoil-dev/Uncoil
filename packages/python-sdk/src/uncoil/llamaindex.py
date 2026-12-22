"""Optional LlamaIndex integration built on its instrumentation dispatcher (span and event handlers)."""
import threading
import uuid
try:
    from llama_index.core.instrumentation import get_dispatcher
    from llama_index.core.instrumentation.event_handlers import BaseEventHandler
    from llama_index.core.instrumentation.span_handlers import BaseSpanHandler
except ImportError as error:
    raise ImportError("Install uncoil-sdk[llamaindex] to use LlamaIndex tracing") from error
from .integrations import Observation, _dict
from . import current_run_id, current_span_id

_KINDS = (("LLM", "llm_call"), ("Retriever", "retrieval"), ("Tool", "tool_call"), ("Embedding", "retrieval"))


def _kind(name):
    owner = name.split(".")[0]
    return next((kind for hint, kind in _KINDS if hint in owner), "agent")


def _inputs(bound):
    given = {key: value for key, value in bound.arguments.items() if key not in ("self", "cls")}
    # Methods taking **kwargs list those arguments under one "kwargs" key; lift them to the top level.
    return {**{k: v for k, v in given.items() if k != "kwargs"}, **(given.get("kwargs") or {})}


class UncoilSpanHandler(BaseSpanHandler):
    """Turns each LlamaIndex span (query, retrieve, LLM call, tool call, ...) into an Uncoil step."""
    options: dict = {}

    def __init__(self, **options):
        super().__init__()
        self.options = options
        self._steps = {}
        self._guard = threading.RLock()

    @classmethod
    def class_name(cls): return "UncoilSpanHandler"

    def step(self, span_id):
        with self._guard: return self._steps.get(span_id)

    def new_span(self, id_, bound_args, instance=None, parent_span_id=None, tags=None, **kwargs):
        name = id_[:-37] if len(id_) > 37 else id_
        with self._guard:
            parent = self._steps.get(parent_span_id)
            outer = not parent and current_run_id() != "unknown"
            step = Observation("llamaindex", "", _inputs(bound_args), self.options, dict(
                run_id=parent.data["runId"] if parent else current_run_id() if outer else str(uuid.uuid4()),
                span_id=str(uuid.uuid4()), parent_span_id=parent.data["spanId"] if parent else current_span_id() if outer else None,
                root=parent is None and not outer, type=_kind(name), name=name))
            self._steps[id_] = step
        return step

    def prepare_to_exit_span(self, id_, bound_args, instance=None, result=None, **kwargs):
        with self._guard: step = self._steps.pop(id_, None)
        if step: step.finish(result if result is not None else "")
        return step

    def prepare_to_drop_span(self, id_, bound_args, instance=None, err=None, **kwargs):
        with self._guard: step = self._steps.pop(id_, None)
        if step: step.finish(error=err or RuntimeError("span dropped"))
        return step


class UncoilEventHandler(BaseEventHandler):
    """Adds the model name and token usage from LlamaIndex LLM events to the matching step."""
    spans: UncoilSpanHandler

    @classmethod
    def class_name(cls): return "UncoilEventHandler"

    def handle(self, event, **kwargs):
        step = self.spans.step(event.span_id) if event.span_id else None
        if not step: return
        kind = type(event).__name__
        model = _dict(getattr(event, "model_dict", None)).get("model")
        if kind.endswith("StartEvent") and isinstance(model, str): step.data["modelId"] = model
        response = getattr(event, "response", None)
        if kind.endswith("EndEvent") and response is not None:
            raw = getattr(response, "raw", None)
            usage = (raw or {}).get("usage") if isinstance(raw, dict) else getattr(raw, "usage", None)
            counts = _dict(usage)
            # Claude's own usage (input_tokens, no prompt_tokens) reports cached tokens beside the input, not inside it.
            full = None if "prompt_tokens" in counts else sum(counts.get(key) or 0 for key in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))
            if usage: step.usage(usage, (raw.get("model") if isinstance(raw, dict) else getattr(raw, "model", None)) or None, full)


def instrument(**options):
    """Register Uncoil on LlamaIndex's root dispatcher. Returns the span handler."""
    spans = UncoilSpanHandler(**options)
    dispatcher = get_dispatcher()
    # Calling instrument() again replaces the earlier handlers instead of recording every step twice.
    dispatcher.span_handlers[:] = [h for h in dispatcher.span_handlers if not isinstance(h, UncoilSpanHandler)]
    dispatcher.event_handlers[:] = [h for h in dispatcher.event_handlers if not isinstance(h, UncoilEventHandler)]
    dispatcher.add_span_handler(spans)
    dispatcher.add_event_handler(UncoilEventHandler(spans=spans))
    return spans
