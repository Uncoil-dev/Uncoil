"""Optional LlamaIndex integration built on its instrumentation dispatcher (span and event handlers)."""
import contextvars
import inspect
import json
import threading
import uuid
import weakref
from asyncio import CancelledError
from urllib.parse import urlparse
try:
    from llama_index.core.base.llms.base import BaseLLM
    from llama_index.core.instrumentation import get_dispatcher
    from llama_index.core.instrumentation.event_handlers import BaseEventHandler
    from llama_index.core.instrumentation.span_handlers import BaseSpanHandler
    from llama_index.core.tools.types import BaseTool
except ImportError as error:
    raise ImportError("Install uncoil-sdk[llamaindex] to use LlamaIndex tracing") from error
from .integrations import Observation, _dict
from . import MAX_PAYLOAD_CHARS, _clean_text, _client, current_run_id, current_span_id

_KINDS = (("LLM", "llm_call"), ("Retriever", "retrieval"), ("Tool", "tool_call"), ("Embedding", "retrieval"))

# LlamaIndex drops every error raised in its span handlers, so a guard stop cannot reach it from here.
_HOW_TO_STOP = "LlamaIndex cannot be stopped from its tracing. Check uncoil.current_guard().stopped between your own calls."


# The methods of a LlamaIndex LLM that call the model. Others, such as `predict`, end up in one of these.
_MODEL_CALLS = tuple(prefix + call for prefix in ("", "a", "stream_", "astream_") for call in ("chat", "complete"))


def _kind(name, instance=None):
    owner, _, method = name.partition(".")
    # By class name alone `OpenAI.chat` would not look like a model call.
    if isinstance(instance, BaseLLM): return "llm_call" if method in _MODEL_CALLS else "agent"
    return next((kind for hint, kind in _KINDS if hint in owner), "agent")


def _inputs(bound, all_text):
    given = {key: value for key, value in bound.arguments.items() if key not in ("self", "cls")}
    if "init_state" in given and hasattr(given.get("start_event"), "model_dump"):
        # A workflow run, which every agent is. The question is in the start event; the state only describes the workflow.
        try: fields = given["start_event"].model_dump()
        except Exception: pass
        else:
            fields = {key: value for key, value in {**fields, **(fields.pop("_data", None) or {})}.items() if value is not None and key != "_data"}
            # Versions before 0.9.0 sent all arguments, where the question can be missing.
            before = _clean_text(given)[:MAX_PAYLOAD_CHARS]
            if all_text or all(_clean_text(value).strip('"') in before for value in fields.values()): return fields
    # Methods taking **kwargs list those arguments under one "kwargs" key; lift them to the top level.
    return {**{k: v for k, v in given.items() if k != "kwargs"}, **(given.get("kwargs") or {})}


def _reply(response, all_text):
    """What to record of a chat reply. Its text form leaves out tool calls, so a reply that makes them is written out. Their
    arguments are new since 0.9.0."""
    message = _get(response, "message")
    try:
        calls = [dict(id=block.tool_call_id, type="function", function=dict(name=block.tool_name, arguments=block.tool_kwargs if isinstance(block.tool_kwargs, str) else json.dumps(block.tool_kwargs, default=str)))
                 for block in _get(message, "blocks") or [] if _get(block, "block_type") == "tool_call"]
        calls = calls or [_dict(call) for call in (_get(message, "additional_kwargs") or {}).get("tool_calls") or []]
        if not all_text: calls = [dict(call, function=dict(name=(call.get("function") or {}).get("name"))) for call in calls]
    except Exception: return response
    return [dict(message=dict(role="assistant", content=_get(message, "content"), tool_calls=calls))] if calls else response


def _get(value, key):
    return value.get(key) if isinstance(value, dict) else getattr(value, key, None)


def _usage_of(response):
    """The token counts and the model of a reply, wherever the provider's LlamaIndex package leaves them."""
    raw = _get(response, "raw")
    # The last event of an OpenAI Responses stream holds the whole reply under `response`.
    source = next((part for part in (raw, _get(raw, "response")) if _get(part, "usage")), None)
    if source is not None: return _get(source, "usage"), _get(source, "model")
    extra = _get(response, "additional_kwargs") or {}
    counts = {key: extra[key] for key in ("prompt_tokens", "completion_tokens") if isinstance(extra.get(key), int)}
    return counts or None, _get(raw, "model")


def _is_openai(address):
    host = urlparse(str(address or "")).hostname or ""
    return host == "api.openai.com" or host.endswith(".api.openai.com")


def _ask_for_stream_usage(llm):
    """OpenAI only counts the tokens of a streamed answer when asked, and LlamaIndex does not ask. Other servers behind
    the same class may refuse the option, so this is for OpenAI's own address, and it never replaces the user's choice."""
    if type(llm).__module__ != "llama_index.llms.openai.base": return
    # A client the user passed in has its own address and leaves `api_base` as it was. The option stays on the LLM for
    # its sync and async calls, so both clients have to point at OpenAI.
    if not all(_is_openai(address) for address in [llm.api_base] + [client.base_url for client in (llm._client, llm._aclient) if client]): return
    if "stream_options" in llm.additional_kwargs: return
    asking = {**llm.additional_kwargs, "stream_options": {"include_usage": True}}
    # Older versions of the package also send the option with calls that do not stream, which OpenAI refuses.
    if "stream_options" in llm.model_copy(update={"additional_kwargs": asking})._get_model_kwargs(): return
    llm.additional_kwargs = asking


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
        return self._steps.get(span_id)

    def end(self, span_id, *args, **kwargs):
        """End a step kept open for its stream, with the run settings it was started under. The garbage collector may call
        this while its thread holds another lock of the SDK, so it takes none here."""
        step = self._steps.pop(span_id, None)
        if not step: return
        step.context.run(step.finish, *args, **kwargs)
        # A method that only hands on this stream gets no events of its own, so it ends together with it.
        outer = self.step(step.wrapped_by)
        if outer and outer.streaming and not outer.model_call: self.end(step.wrapped_by, *args, **kwargs)

    def new_span(self, id_, bound_args, instance=None, parent_span_id=None, tags=None, **kwargs):
        name = id_[:-37] if len(id_) > 37 else id_
        kind = _kind(name, instance)
        if kind == "llm_call" and "stream" in name and self.options.get("stream_usage") is not False:
            try: _ask_for_stream_usage(instance)
            except Exception: pass  # Without it the step has no token counts.
        method = name
        if isinstance(instance, BaseTool):
            # The tool's own name; every plain function would be called `FunctionTool.acall`.
            try: name = instance.metadata.name or name
            except Exception: pass
        with self._guard:
            parent = self._steps.get(parent_span_id)
            outer = not parent and current_run_id() != "unknown"
            step = Observation("llamaindex", "", _inputs(bound_args, getattr(_client(self.options.get("client")), "capture_all_text", False)), self.options, dict(
                run_id=parent.data["runId"] if parent else current_run_id() if outer else str(uuid.uuid4()),
                span_id=str(uuid.uuid4()), parent_span_id=parent.data["spanId"] if parent else current_span_id() if outer else None,
                root=parent is None and not outer, type=kind, name=name, report_only=True, how_to_stop=_HOW_TO_STOP))
            step.method = method
            step.context, step.model_call, step.streaming, step.wraps_call, step.wrapped_by = contextvars.copy_context(), False, False, False, None
            if parent and kind == "llm_call" and _kind(parent.method, instance) == "llm_call":
                # Some providers build `complete` on `chat`, and both report the same tokens. Count the inner call only.
                parent.data["spanType"], parent.wraps_call, step.wrapped_by = "agent", True, parent_span_id
            self._steps[id_] = step
        return step

    def prepare_to_exit_span(self, id_, bound_args, instance=None, result=None, **kwargs):
        with self._guard:
            step = self._steps.get(id_)
            if step and (step.model_call or step.wraps_call) and (inspect.isgenerator(result) or inspect.isasyncgen(result)):
                # The answer is still to come; the event handler ends the step. If nobody reads it, no event arrives.
                step.streaming = True
                step.hold("output", "error")  # versions before 0.9.0 ended the step before the answer came
                weakref.finalize(result, self.end, id_, reader_left=True)
                return step
            self._steps.pop(id_, None)
        if step: step.finish("" if result is None else _reply(result, step.all_text) if step.data["spanType"] == "llm_call" else result)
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
        if kind == "ExceptionEvent" and step.streaming:
            # Closing the stream early, or cancelling the task that reads it, is the reader's choice and not a failure.
            left = isinstance(event.exception, (GeneratorExit, CancelledError))
            return self.spans.end(event.span_id, error=None if left else event.exception, reader_left=left)
        if kind.startswith("LLM") and kind.endswith("StartEvent"):
            details = _dict(getattr(event, "model_dict", None))
            step.model_call = True
            step.data["modelId"] = details.get("model") or details.get("model_name") or step.data["modelId"]
        response = getattr(event, "response", None)
        if kind.endswith("EndEvent"):
            if response is not None and step.data["spanType"] == "llm_call":
                usage, model = _usage_of(response)
                counts = _dict(usage)
                # Claude's own usage (input_tokens, no prompt_tokens) reports cached tokens beside the input, not inside it.
                full = None if "prompt_tokens" in counts else sum(counts.get(key) or 0 for key in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))
                if usage: step.usage(usage, model or None, full)
            if step.streaming: self.spans.end(event.span_id, _reply(response, step.all_text) if response is not None else "")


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
